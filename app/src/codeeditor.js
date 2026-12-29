// BAJEN: the editor in BAJEN IDE. It's Monaco, the editor that VS Code and Cursor are built on. It has the same
// functions as the Neovim editor in renderer.js, so the rest of BAJEN doesn't need to know which of them is showing.
// "app" is what it needs from renderer.js.

window.createCodeEditor = function (app) {
  const { config, toast, ask } = app;
  let { theme } = app;
  const parent = document.getElementById('editor');
  const sideParent = document.getElementById('side-editor');
  const debug = app.debug;
  const docs = new Map(); // path -> { path, model, savedVersion, stamp, view, hidden, conflict }
  let monaco = null;
  let editor = null;       // the left side
  let side = null;         // the right side, when two files are side by side
  let last = null;         // the one you're in, or were in last
  let sideFile = null;
  let languages = null;
  let current = null;
  let active = false;
  let fontSize = app.fontSize();
  let turn = 0;

  // ---------- starting Monaco, the first time it's needed ----------
  let loading = null;
  function load() {
    if (!loading) loading = start();
    return loading;
  }
  async function start() {
    const base = new URL('../node_modules/monaco-editor/min/vs', location.href).href;
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${base}/editor/editor.main.css` });
    document.head.appendChild(css);
    await new Promise((resolve, reject) => {
      const script = Object.assign(document.createElement('script'), { src: `${base}/loader.js`, onload: resolve, onerror: () => reject(new Error('Monaco is missing: run "npm install" in the app folder')) });
      document.head.appendChild(script);
    });
    window.require.config({ paths: { vs: base } });
    await new Promise((resolve, reject) => window.require(['vs/editor/editor.main'], resolve, reject));
    monaco = window.monaco || await new Promise((resolve) => window.require(['vs/index'], resolve));
    await colourFunctions();
    // Every column in a CSV file gets its own colour. Point at a value to see which column it is.
    monaco.languages.register({ id: 'csv' });
    const COLUMNS = 8;
    monaco.languages.setMonarchTokensProvider('csv', { defaultToken: 'col0', tokenizer: Object.fromEntries(['root', ...Array.from({ length: COLUMNS }, (_, i) => `c${i}`)].map((state) => {
      const i = state === 'root' ? 0 : Number(state.slice(1));
      const rules = [[/"(?:[^"]|"")*"?/, `col${i}`], [/[,;\t|]/, { token: 'delimiter.csv', switchTo: `@c${(i + 1) % COLUMNS}` }], [/[^",;\t|]+/, `col${i}`]];
      return [state, state === 'root' ? rules : [[/^(?=.)/, { token: '', switchTo: '@root' }], ...rules]]; // a new line starts at the first column
    })) });
    monaco.languages.registerHoverProvider('csv', {
      provideHover(model, { lineNumber, column }) {
        const sep = window.csvSeparator(model.getLineContent(1), model.uri.path);
        const cells = (n) => (window.parseCsv(model.getLineContent(n), sep).rows[0] || []);
        const at = Math.max(0, (window.parseCsv(model.getLineContent(lineNumber).slice(0, column - 1), sep).rows[0] || ['']).length - 1);
        return cells(lineNumber).length ? { contents: [{ value: `Column ${at + 1}: ${String(cells(1)[at] || '').replace(/[\\`*_[\]<>#]/g, '\\$&')}` }] } : null;
      },
    });
    setTheme();

    const ts = monaco.typescript || monaco.languages.typescript;
    for (const defaults of [ts.javascriptDefaults, ts.typescriptDefaults]) {
      // Monaco knows some JavaScript itself, but it can't see your other files and packages. codelang.js can, so this rests.
      defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true, noSuggestionDiagnostics: true });
      defaults.setModeConfiguration({});
    }
    // Prettier tidies up these, so Monaco's own simpler way rests.
    for (const kind of ['cssDefaults', 'scssDefaults', 'lessDefaults']) { // @tailwind and @apply aren't mistakes
      const d = (monaco.css || monaco.languages.css || {})[kind];
      if (d) d.setOptions({ ...d.options, lint: { ...(d.options || {}).lint, unknownAtRules: 'ignore' } });
    }
    const kinds = ['json', 'css', 'html'].map((name) => monaco[name] || monaco.languages[name] || {});
    for (const d of kinds.flatMap((kind) => [kind.jsonDefaults, kind.cssDefaults, kind.scssDefaults, kind.lessDefaults, kind.htmlDefaults])) {
      if (d) d.setModeConfiguration({ ...d.modeConfiguration, documentFormattingEdits: false, documentRangeFormattingEdits: false });
    }
    monaco.languages.registerDocumentFormattingEditProvider(PRETTIER, { displayName: 'Prettier', provideDocumentFormattingEdits: tidy });

    startSnippets().catch((err) => console.warn(`snippets: ${err.message}`));
    editor = makeEditor(parent);
    last = editor;
    languages = window.startLanguages(monaco, { root: app.root, docs, loadHidden });
    debug.start(monaco, { path: () => pathOf(focusedEditor()) });
    debug.watch(editor);

    // "Go to definition" in another file opens it in a tab.
    monaco.editor.registerEditorOpener({
      openCodeEditor(_source, uri, at) {
        if (uri.scheme !== 'file') return false;
        const p = at && (at.startLineNumber ? { line: at.startLineNumber, col: at.startColumn } : { line: at.lineNumber, col: at.column });
        app.openFile(uri.path, p);
        return true;
      },
    });
    monaco.editor.onDidChangeMarkers(problemsSoon);
  }

  // ---------- snippets: "rafce" becomes a whole React component (themes.js finds them) ----------
  async function startSnippets() {
    const SAME = { javascriptreact: 'javascript', typescriptreact: 'typescript', shellscript: 'shell', jsonc: 'json' }; // what Monaco calls them
    const byLanguage = new Map();
    for (const s of await window.bajen.snippets()) {
      const language = SAME[s.language] || s.language;
      const list = byLanguage.get(language) || byLanguage.set(language, new Map()).get(language);
      list.set(`${s.prefix}\n${s.body}`, s);
    }
    const everywhere = [...(byLanguage.get('*') || new Map()).values()];
    byLanguage.delete('*');
    for (const { id } of everywhere.length ? monaco.languages.getLanguages() : []) if (!byLanguage.has(id)) byLanguage.set(id, new Map());
    const L = monaco.languages;
    for (const [language, own] of byLanguage) {
      const list = [...own.values(), ...everywhere];
      L.registerCompletionItemProvider(language, {
        provideCompletionItems(model, position) {
          const line = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
          const word = model.getWordUntilPosition(position);
          const tail = line.match(/\S*$/)[0].toLowerCase(); // some start with a sign, like #region
          if (!tail || line[word.startColumn - 2] === '.') return { suggestions: [] };
          return {
            suggestions: list.flatMap((s) => {
              const low = s.prefix.toLowerCase();
              const start = low.startsWith(tail) ? position.column - tail.length : word.word && low[0] === word.word[0].toLowerCase() ? word.startColumn : 0;
              return start ? [{
                label: { label: s.prefix, description: s.about }, kind: L.CompletionItemKind.Snippet, detail: s.from, documentation: { value: `${s.about}\n\n\`\`\`${language}\n${s.body.replace(/\$\{\d+:(\$\{\w+\}|[^{}$]*)\}|\$\{?\d+\}?/g, '$1')}\n\`\`\`` },
                insertText: s.body, insertTextRules: L.CompletionItemInsertTextRule.InsertAsSnippet, range: new monaco.Range(position.lineNumber, start, position.lineNumber, position.column),
              }] : [];
            }),
          };
        },
      });
    }
  }

  // ---------- Prettier ----------
  const PRETTIER = ['javascript', 'typescript', 'css', 'scss', 'less', 'html', 'json', 'markdown', 'mdx', 'yaml', 'graphql'];
  async function tidy(model, options, token) {
    const res = await window.bajen.format({ file: model.uri.path, text: model.getValue(), tabWidth: options.tabSize, useTabs: !options.insertSpaces });
    if (token.isCancellationRequested || model.isDisposed()) return [];
    if (res.error) toast(`Prettier couldn't read ${model.uri.path.split('/').pop()}: ${res.error}`);
    else if (res.skipped) toast(res.skipped);
    return typeof res.text === 'string' ? [{ range: model.getFullModelRange(), text: res.text }] : [];
  }
  // Ctrl+S. Saving by itself never moves your code around while you type, just like in Cursor.
  async function saveAsked(ed) {
    const file = pathOf(ed);
    if (config.formatOnSave) { try { await ed.getAction('editor.action.formatDocument').run(); } catch { /* nothing can tidy up this kind of file */ } }
    return save(file, true);
  }

  const focusedEditor = () => (side && sideFile && app.sideFocused() ? side : editor);
  const pathOf = (ed) => (ed === side ? sideFile : current);

  function makeEditor(into) {
    const box = document.createElement('div');
    box.className = 'code-editor';
    into.appendChild(box);
    const ed = monaco.editor.create(box, {
      model: null, theme: 'bajen', automaticLayout: true, fixedOverflowWidgets: true,
      fontFamily: `"${config.editorFontFamily || config.fontFamily}", monospace`, fontSize, fontLigatures: false,
      minimap: { enabled: !!config.minimap }, wordWrap: config.wordWrap ? 'on' : 'off', glyphMargin: true, scrollBeyondLastLine: true, smoothScrolling: true, padding: { top: 4 },
      renderLineHighlight: 'all', cursorBlinking: 'smooth', bracketPairColorization: { enabled: true }, guides: { indentation: true },
      stickyScroll: { enabled: true }, overviewRulerBorder: false, linkedEditing: true, multiCursorModifier: 'alt', unicodeHighlight: { ambiguousCharacters: false },
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    });
    // With two editors, addCommand would always act on the newest one: these ask which one you're in.
    const K = monaco.KeyCode, M = monaco.KeyMod;
    ed.addAction({ id: 'bajen.save', label: 'Save', keybindings: [M.CtrlCmd | K.KeyS], run: () => saveAsked(ed) });
    ed.addAction({ id: 'bajen.themes', label: 'Choose a theme', keybindings: [M.chord(M.CtrlCmd | K.KeyK, M.CtrlCmd | K.KeyT)], run: app.chooseTheme });
    ed.addAction({ id: 'bajen.format', label: 'Tidy up the code', keybindings: [M.Shift | M.Alt | K.KeyF], run: () => ed.getAction('editor.action.formatDocument').run() });
    ed.addAction({ id: 'bajen.palette', label: 'Everything BAJEN can do', keybindings: [K.F1], run: app.palette });
    ed.onDidChangeCursorPosition(() => { showState(); blameSoon(); });
    ed.onDidChangeModel(showState);
    ed.onDidFocusEditorText(() => { last = ed; checkDisk(); showState(); blameSoon(); });
    return ed;
  }

  // Monaco paints function names like any other word. Cursor doesn't, so teach the common languages the difference.
  async function colourFunctions() {
    const name = /[a-zA-Z_$][\w$]*(?=\s*\()/;
    const known = { cases: { '@keywords': 'keyword', '@default': 'function' } };
    const rules = {
      python: [
        [/(def)(\s+)([a-zA-Z_]\w*)/, ['keyword', 'white', 'function']], [/(class)(\s+)([a-zA-Z_]\w*)/, ['keyword', 'white', 'type.name']],
        [/\b(self|cls)\b/, 'variable.self'], [/@[a-zA-Z_][\w.]*/, 'tag.decorator'], [name, known],
      ],
      javascript: [[/\bthis\b/, 'variable.self'], [name, known]],
      typescript: [[/\bthis\b/, 'variable.self'], [name, known]],
      go: [[name, known]], rust: [[name, known]], lua: [[name, known]],
    };
    for (const [id, extra] of Object.entries(rules)) {
      const language = monaco.languages.getLanguages().find((l) => l.id === id && l.loader);
      if (!language) continue;
      try {
        const { language: def } = await language.loader();
        const at = def.tokenizer.common ? 'common' : 'root';
        def.tokenizer[at].unshift(...extra);
      } catch (err) { console.warn(`colours for ${id}: ${err.message}`); }
    }
  }

  function setTheme() {
    const c = { ...theme.code };
    const t = theme.terminal;
    const plain = t.foreground;
    const hex = (v) => (v || plain).replace('#', '');
    const rule = (token, colour, fontStyle) => ({ token, foreground: hex(colour), ...(fontStyle ? { fontStyle } : {}) });
    const sky = theme.window.skyTop;
    const accent = theme.accent || t.cursor;
    const [added, changed, removed] = [c.added || t.green, c.changed || t.blue, c.removed || t.red];
    monaco.editor.defineTheme('bajen', {
      base: theme.light ? 'vs' : 'vs-dark', inherit: true,
      rules: [
        rule('', plain), rule('comment', c.comment || t.brightBlack, 'italic'), rule('string', c.string || t.green), rule('string.escape', c.escape), rule('regexp', c.escape || t.cyan),
        rule('string.key', c.key), rule('string.value', c.string || t.green), rule('string.link', c.link || t.blue),
        rule('number', c.number || t.yellow), rule('constant', c.number || t.yellow), rule('keyword', c.keyword || t.magenta), rule('keyword.json', c.number || t.yellow),
        rule('operator', c.operator), rule('delimiter', c.bracket), rule('function', c.function || t.blue), rule('predefined', c.builtinFunction || t.blue),
        rule('type', c.type || t.cyan), rule('type.identifier.js', plain), rule('type.identifier.python', plain), rule('variable.self', c.self, 'italic'), rule('variable', plain), rule('variable.predefined', c.self),
        rule('tag', c.tag || t.red), rule('tag.decorator', c.decorator), rule('delimiter.html', c.tagBracket), rule('attribute.name', c.attribute), rule('attribute.value', c.string || t.green),
        ...[plain, t.blue, t.yellow, t.magenta, t.cyan, t.green, t.red, t.brightYellow].map((colour, i) => rule(`col${i}`, colour)), rule('delimiter.csv', c.separator),
        rule('attribute.name.css', c.key), rule('keyword.md', c.heading, 'bold'), rule('strong', c.bold, 'bold'), rule('emphasis', c.bold, 'italic'), rule('variable.md', c.inlineCode), rule('string.md', c.inlineCode),
      ],
      colors: {
        'editor.background': '#00000000', 'editorGutter.background': '#00000000', 'editor.foreground': plain,
        'editorLineNumber.foreground': `${plain}55`, 'editorLineNumber.activeForeground': `${plain}dd`, 'editorCursor.foreground': accent,
        'editor.selectionBackground': t.selectionBackground, 'editor.inactiveSelectionBackground': `${t.selectionBackground}99`,
        'editor.lineHighlightBackground': `${plain}0c`, 'editor.lineHighlightBorder': '#00000000', 'editorIndentGuide.background1': `${plain}18`, 'editorIndentGuide.activeBackground1': `${plain}40`,
        'editorStickyScroll.background': sky, 'editorStickyScrollHover.background': theme.window.skyBottom, 'editorOverviewRuler.background': '#00000000',
        'editorError.foreground': c.error || t.red, 'editorWarning.foreground': c.warning || t.yellow, 'editorInfo.foreground': changed,
        'editorWidget.background': sky, 'editorWidget.foreground': plain, 'editorWidget.border': `${plain}33`, 'editorHoverWidget.background': sky, 'editorHoverWidget.border': `${plain}33`,
        'editorSuggestWidget.background': sky, 'editorSuggestWidget.selectedBackground': `${accent}33`, 'editorSuggestWidget.highlightForeground': accent, 'editorSuggestWidget.focusHighlightForeground': accent,
        'input.background': theme.window.skyBottom, 'input.foreground': plain, 'input.border': `${plain}33`, 'focusBorder': accent, 'list.hoverBackground': `${plain}14`,
        'quickInput.background': sky, 'quickInput.foreground': plain, 'quickInputList.focusBackground': `${accent}33`, 'quickInputList.focusForeground': plain, 'menu.background': sky, 'menu.foreground': plain, 'menu.selectionBackground': `${accent}33`, 'menu.selectionForeground': plain,
        'peekViewEditor.background': theme.window.skyBottom, 'peekViewResult.background': sky, 'peekViewTitle.background': sky, 'peekView.border': accent,
        'scrollbarSlider.background': `${plain}20`, 'scrollbarSlider.hoverBackground': `${plain}38`, 'scrollbarSlider.activeBackground': `${plain}50`, 'scrollbar.shadow': '#00000000',
        // Colours for changed lines that don't depend on telling red from green: the + and - in the margin say it too.
        'diffEditor.insertedLineBackground': `${added}1c`, 'diffEditor.insertedTextBackground': `${added}3c`, 'diffEditor.removedLineBackground': `${removed}1c`, 'diffEditor.removedTextBackground': `${removed}3c`,
        'diffEditor.diagonalFill': `${plain}14`, 'diffEditor.unchangedRegionBackground': `${plain}0c`, 'diffEditor.unchangedRegionForeground': plain, 'diffEditorGutter.insertedLineBackground': `${added}2c`, 'diffEditorGutter.removedLineBackground': `${removed}2c`,
        'editorOverviewRuler.addedForeground': added, 'editorOverviewRuler.modifiedForeground': changed, 'editorOverviewRuler.deletedForeground': removed,
      },
    });
    monaco.editor.setTheme('bajen');
  }

  // ---------- files ----------
  const isModified = (file) => { const d = docs.get(file); return !!d && !d.hidden && d.model.getAlternativeVersionId() !== d.savedVersion; };
  const mine = () => [...docs.values()].filter((d) => !d.hidden);
  const modifiedFiles = () => mine().filter((d) => isModified(d.path)).map((d) => d.path);

  function tell(d) { d.told = isModified(d.path); app.changed(d.path); window.bajen.setUnsaved(modifiedFiles().length > 0); }

  const EXTRA = { toml: 'ini', env: 'shell', fish: 'shell', zsh: 'shell', jsonc: 'json', lock: 'plaintext', astro: 'html', csv: 'csv', tsv: 'csv', ipynb: 'json' };
  function makeDoc(file, res, hidden) {
    const name = file.split('/').pop();
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    const uri = monaco.Uri.file(file);
    const model = monaco.editor.getModel(uri) || monaco.editor.createModel(res.text, EXTRA[ext], uri);
    const d = { path: file, model, savedVersion: model.getAlternativeVersionId(), stamp: res.stamp, view: null, hidden, conflict: false, timer: null, base: null, marks: null };
    docs.set(file, d);
    model.onDidChangeContent(() => {
      if (d.hidden) { d.hidden = false; app.addTab(d.path); opened(d); } // a rename changed a file that wasn't open
      const now = isModified(d.path);
      if (now !== !!d.told) tell(d);
      if (d.path === current) app.textChanged(d.path);
      debug.textChanged(d.path, model);
      marksSoon(d);
      clearTimeout(d.timer);
      if (config.autoSave !== false && now && !d.conflict) d.timer = setTimeout(() => save(d.path, false), 1000);
    });
    return d;
  }
  function opened(d) {
    languages.open(d.model, d.path);
    debug.opened(d.path, d.model);
    readBase(d);
  }
  const reading = new Map(); // so the same file is never read twice at once
  function read(file, hidden) {
    const have = docs.get(file);
    if (have) { if (have.hidden && !hidden) { have.hidden = false; opened(have); } return Promise.resolve(have); }
    if (!reading.has(file)) {
      reading.set(file, window.bajen.readFile(file).then((res) => {
        if (res.error) return { error: res.error };
        const d = makeDoc(file, res, hidden);
        if (!hidden) opened(d);
        return d;
      }).finally(() => reading.delete(file)));
    }
    return reading.get(file).then((d) => { if (!hidden && d.hidden) { d.hidden = false; opened(d); } return d; });
  }
  async function loadHidden(file) { await read(file, true); }

  async function open(file, at) {
    const mineTurn = ++turn;
    current = file;
    active = true;
    try { await load(); } catch (err) { toast(err.message); return; }
    const d = await read(file, false);
    if (d.error) { toast(d.error); app.gone(file); return; }
    if (mineTurn !== turn || !active) return; // you've gone on to another file
    const before = editor.getModel() && mine().find((o) => o.model === editor.getModel());
    if (before && before !== d) before.view = editor.saveViewState();
    if (before !== d) {
      editor.setModel(d.model);
      if (d.view) editor.restoreViewState(d.view);
      app.textChanged(file);
      drawMarks(d);
    }
    if (at) {
      const p = d.model.validatePosition({ lineNumber: at.line, column: at.col || 1 });
      editor.setPosition(p);
      editor.revealPositionInCenter(p);
    }
    editor.focus();
    showState();
    blameSoon();
    checkDisk();
  }

  // The right side. Gives false if the file can't be opened.
  let sideTurn = 0;
  async function openSide(file, at) {
    const mineTurn = ++sideTurn;
    sideFile = file;
    active = true;
    try { await load(); } catch (err) { toast(err.message); return false; }
    const d = await read(file, false);
    if (d.error) { toast(d.error); return false; }
    if (mineTurn !== sideTurn || !active) return true;
    if (!side) { side = makeEditor(sideParent); debug.watch(side); }
    if (side.getModel() !== d.model) {
      const before = side.getModel() && mine().find((o) => o.model === side.getModel());
      if (before) before.sideView = side.saveViewState();
      side.setModel(d.model);
      if (d.sideView) side.restoreViewState(d.sideView);
      drawMarks(d);
    }
    if (at) {
      const p = d.model.validatePosition({ lineNumber: at.line, column: at.col || 1 });
      side.setPosition(p);
      side.revealPositionInCenter(p);
    }
    side.focus();
    showState();
    blameSoon();
    return true;
  }
  // A file's changes: the old text to the left, the new to the right (or in one list, if you'd rather).
  let diff = null;
  async function showDiff(into, name, { before, after }, together) {
    await load();
    if (!diff) {
      const box = Object.assign(document.createElement('div'), { className: 'code-editor' });
      into.appendChild(box);
      diff = monaco.editor.createDiffEditor(box, {
        theme: 'bajen', automaticLayout: true, readOnly: true, originalEditable: false, renderValidationDecorations: 'off', renderSideBySideInlineBreakpoint: 420,
        fontFamily: `"${config.editorFontFamily || config.fontFamily}", monospace`, fontSize, fontLigatures: false, minimap: { enabled: false }, scrollBeyondLastLine: false,
        renderOverviewRuler: false, hideUnchangedRegions: { enabled: true }, unicodeHighlight: { ambiguousCharacters: false }, stickyScroll: { enabled: false }, renderMarginRevertIcon: false,
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
      });
    }
    diff.updateOptions({ renderSideBySide: !together });
    const old = diff.getModel();
    const same = old && old.name === name;
    if (same && old.original.getValue() === before && old.modified.getValue() === after) return;
    const ext = name.split('/').pop().split('.').pop().toLowerCase();
    const make = (side, text) => monaco.editor.createModel(text, EXTRA[ext], monaco.Uri.from({ scheme: 'bajen-diff', path: `/${side}-${++diffs}/${name.split('/').pop()}` }));
    const view = same && diff.saveViewState();
    const next = { original: make('before', before), modified: make('after', after), name };
    diff.setModel(next);
    diff.getModel().name = name;
    if (old) { old.original.dispose(); old.modified.dispose(); }
    if (view) diff.restoreViewState(view);
  }
  let diffs = 0;

  function closeSide(file, keep) {
    if (sideFile === file) { sideFile = null; sideTurn++; if (side) side.setModel(null); last = editor; }
    if (keep) return;
    drop(file);
    window.bajen.setUnsaved(modifiedFiles().length > 0);
    problemsSoon();
  }

  // Saves one file. "asked" means you pressed Ctrl+S, so say what happens. Gives true if it's saved.
  async function save(file, asked) {
    const d = docs.get(file);
    if (!d || d.hidden) return true;
    clearTimeout(d.timer);
    if (!isModified(file)) return true;
    if (d.saving) { await d.saving; return save(file, asked); }
    let finish;
    d.saving = new Promise((resolve) => { finish = resolve; });
    try {
      const version = d.model.getAlternativeVersionId();
      const text = d.model.getValue(undefined, true);
      let res = await window.bajen.writeFile(file, text, d.stamp);
      if (res.changed) {
        d.conflict = true; // no more saving by itself until you've chosen
        if (!asked) { if (!d.warned) toast(`${file.split('/').pop()} has changed on disk: press Ctrl+S to choose`); d.warned = true; return false; }
        const answer = await ask(`${file.split('/').pop()} has changed on disk`, 'Something else has changed or removed it since you opened it. Which one do you want to keep?', ['Mine', 'The one on disk', 'Cancel']);
        if (answer === 1) { d.conflict = d.warned = false; await reloadDoc(d); return true; }
        if (answer !== 0) return false;
        res = await window.bajen.writeFile(file, text, null);
      }
      if (res.error) { toast(`Couldn't save ${file.split('/').pop()}: ${res.error}`); return false; }
      d.conflict = d.warned = false;
      d.stamp = res.stamp;
      d.savedVersion = version;
      languages.saved(d.model);
      tell(d);
      return true;
    } finally { d.saving = null; finish(); }
  }
  async function saveAll() {
    const failed = [];
    for (const file of modifiedFiles()) if (!await save(file, true)) failed.push(file.split('/').pop());
    return failed.join(', ');
  }

  // Something else changed the file: show the new text. Ctrl+Z still goes back.
  async function reloadDoc(d) {
    const res = await window.bajen.readFile(d.path);
    if (res.error || d.model.isDisposed()) return;
    d.stamp = res.stamp;
    if (res.text !== d.model.getValue(undefined, true)) {
      const views = [editor, side].filter((ed) => ed && ed.getModel() === d.model).map((ed) => [ed, ed.saveViewState()]);
      d.savedVersion = -1;
      d.model.pushStackElement();
      d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text: res.text }], () => null);
      d.model.pushStackElement();
      for (const [ed, view] of views) ed.restoreViewState(view);
    }
    clearTimeout(d.timer);
    d.savedVersion = d.model.getAlternativeVersionId();
    tell(d);
  }
  let checking = false;
  async function checkDisk() {
    if (checking || !active || document.hidden) return;
    checking = true;
    try {
      const list = [...docs.values()].filter((d) => !d.saving);
      const stamps = await window.bajen.folderStamps(list.map((d) => d.path));
      for (const [i, d] of list.entries()) {
        if (stamps[i] === null || stamps[i] === d.stamp || d.saving || isModified(d.path) || docs.get(d.path) !== d) continue;
        await reloadDoc(d);
      }
    } finally { checking = false; }
  }
  setInterval(checkDisk, 1500);

  function drop(file) {
    const d = docs.get(file);
    if (!d) return;
    clearTimeout(d.timer);
    docs.delete(file);
    for (const ed of [editor, side]) if (ed && ed.getModel() === d.model) ed.setModel(null);
    debug.closed(d.path);
    d.model.dispose();
  }
  function close(file) {
    if (app.onSide(file)) { if (editor && current === file) editor.setModel(null); } // it's still open on the right
    else drop(file);
    if (current === file) current = null;
    window.bajen.setUnsaved(modifiedFiles().length > 0);
    problemsSoon();
  }
  function renamePath(from, to) {
    for (const d of [...docs.values()]) {
      if (d.path !== from && !d.path.startsWith(`${from}/`)) continue;
      const path = to + d.path.slice(from.length);
      const text = d.model.getValue(undefined, true);
      const [modified, hidden, shown, stamp] = [isModified(d.path), d.hidden, current === d.path, d.stamp];
      const view = shown && editor.saveViewState();
      const onSide = sideFile === d.path && side;
      const sideView = onSide && side.saveViewState();
      drop(d.path);
      if (hidden) continue;
      const next = makeDoc(path, { text, stamp }, false);
      if (modified) { next.savedVersion = -1; if (config.autoSave !== false) next.timer = setTimeout(() => save(path, false), 1000); }
      opened(next);
      if (shown) { current = path; editor.setModel(next.model); if (view) editor.restoreViewState(view); }
      if (onSide) { sideFile = path; side.setModel(next.model); if (sideView) side.restoreViewState(sideView); }
    }
  }

  // ---------- the status line, problems, changed lines and who changed them ----------
  function showState() {
    const ed = focusedEditor();
    if (!active || !ed || (ed === editor && app.shown() !== current) || !docs.has(pathOf(ed)) || !ed.getModel()) return;
    const p = ed.getPosition();
    const picked = ed.getModel().getValueLengthInRange(ed.getSelection());
    const { indentSize, insertSpaces } = ed.getModel().getOptions();
    app.state({ line: p.lineNumber, col: p.column, picked, indent: `${insertSpaces ? 'Spaces' : 'Tab size'}: ${indentSize}`, language: ed.getModel().getLanguageId() });
  }

  let problemTimer = null;
  function problemsSoon() {
    clearTimeout(problemTimer);
    problemTimer = setTimeout(() => {
      if (!active) return;
      const S = monaco.MarkerSeverity;
      const level = { [S.Error]: 1, [S.Warning]: 2, [S.Info]: 3 };
      app.problems(mine().flatMap((d) => monaco.editor.getModelMarkers({ resource: d.model.uri }).map((m) => ({
        path: d.path, line: m.startLineNumber, col: m.startColumn, severity: level[m.severity], text: m.message, source: m.source || '',
        code: m.code && (typeof m.code === 'object' ? m.code.value : m.code),
      }))));
    }, 100);
  }

  async function readBase(d) {
    const res = await window.bajen.gitBase(d.path);
    const base = res && typeof res.text === 'string' ? res.text.split(/\r?\n/) : null;
    if (d.base && base && base.join('\n') === d.base.join('\n')) return;
    d.base = base;
    marksSoon(d);
  }
  // A commit or "stage" changes what the lines are compared with.
  setInterval(() => { if (active && !document.hidden) for (const f of new Set([current, sideFile])) if (docs.has(f)) readBase(docs.get(f)); }, 5000);

  // Which lines are new or changed compared with git: [{ kind, from, to }], and where lines were removed.
  function compare(old, now) {
    let start = 0;
    while (start < old.length && start < now.length && old[start] === now[start]) start++;
    let a = old.length, b = now.length;
    while (a > start && b > start && old[a - 1] === now[b - 1]) { a--; b--; }
    const n = a - start, m = b - start;
    if (!n && !m) return [];
    const blocks = [];
    const add = (i, i2, j, j2) => {
      if (i === i2 && j === j2) return;
      if (j === j2) blocks.push({ kind: 'removed', from: Math.max(1, j), to: Math.max(1, j) });
      else blocks.push({ kind: i === i2 ? 'added' : 'changed', from: j + 1, to: j2 });
    };
    if (n * m > 4e6) { add(start, a, start, b); return blocks; } // a huge change: one block
    // The longest list of lines they have in common.
    const w = m + 1;
    const len = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      len[i * w + j] = old[start + i] === now[start + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
    let i = 0, j = 0, i0 = 0, j0 = 0;
    while (i < n && j < m) {
      if (old[start + i] === now[start + j]) { add(start + i0, start + i, start + j0, start + j); i0 = ++i; j0 = ++j; }
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++; else j++;
    }
    add(start + i0, a, start + j0, b);
    return blocks;
  }
  function marksSoon(d) {
    clearTimeout(d.markTimer);
    d.markTimer = setTimeout(() => drawMarks(d), 250);
  }
  function drawMarks(d) {
    if (d.model.isDisposed() || ![editor, side].some((ed) => ed && ed.getModel() === d.model)) return;
    const blocks = d.base ? compare(d.base, d.model.getLinesContent()) : [];
    const last = d.model.getLineCount();
    d.marks = d.model.deltaDecorations(d.marks || [], blocks.map(({ kind, from, to }) => ({
      range: new monaco.Range(Math.min(from, last), 1, Math.min(to, last), 1),
      options: { isWholeLine: true, linesDecorationsClassName: `code-mark ${kind}`, overviewRuler: { color: { id: `editorOverviewRuler.${{ added: 'added', changed: 'modified', removed: 'deleted' }[kind]}Foreground` }, position: monaco.editor.OverviewRulerLane.Left } },
    })));
  }

  let blameTimer = null;
  let blameLine = null; // the faint text that's showing
  function ago(time) {
    const s = Math.max(0, Date.now() / 1000 - time);
    for (const [size, name] of [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
      const n = Math.floor(s / size);
      if (n >= 1) return `${n} ${name}${n === 1 ? '' : 's'} ago`;
    }
    return 'just now';
  }
  function blameSoon() {
    clearTimeout(blameTimer);
    if (blameLine) { blameLine.clear(); blameLine = null; }
    blameTimer = setTimeout(async () => {
      const ed = focusedEditor();
      const d = docs.get(pathOf(ed));
      if (!active || !d || !d.base || !ed.getModel()) return;
      const line = ed.getPosition().lineNumber;
      const version = d.model.getVersionId();
      const res = await window.bajen.gitBlame(d.path, line, d.model.getValue(undefined, true));
      if (!res || res.error || !res.hash || d.model.isDisposed() || ed.getModel() !== d.model || version !== d.model.getVersionId() || ed.getPosition().lineNumber !== line) return;
      const text = /^0+$/.test(res.hash) ? 'You · Not committed yet' : `${res.you ? 'You' : res.author}, ${ago(res.time)} · ${res.summary}`;
      const end = d.model.getLineMaxColumn(line);
      if (blameLine) blameLine.clear();
      blameLine = ed.createDecorationsCollection([{ range: new monaco.Range(line, end, line, end), options: { showIfCollapsed: true, after: { content: `    ${text}`, inlineClassName: 'code-blame', cursorStops: monaco.editor.InjectedTextCursorStops.None } } }]);
    }, 700);
  }

  return {
    name: 'cursor',
    setTheme(next) { theme = next; if (monaco) setTheme(); },
    get autoSave() { return config.autoSave !== false; },
    openSide, closeSide, showDiff,
    look: () => ({ fontFamily: `"${config.editorFontFamily || config.fontFamily}", monospace`, fontSize, fontLigatures: false, bracketPairColorization: { enabled: true }, unicodeHighlight: { ambiguousCharacters: false } }),
    monaco: async () => { await load(); return monaco; },
    selection: () => { const ed = focusedEditor(); return ed && ed.getModel() ? ed.getModel().getValueInRange(ed.getSelection()) : ''; },
    nextChange: (way) => diff && diff.goToDiff(way),
    sidePosition: () => (side && side.getModel() ? { line: side.getPosition().lineNumber, col: side.getPosition().column } : null),
    setOptions(options) { for (const ed of [editor, side]) if (ed) ed.updateOptions(options); },
    open, close, save, saveAll, isModified, renamePath, showState,
    restore: (_files, first, at) => open(first, at),
    unsaved: () => ({ files: modifiedFiles(), untitled: 0 }),
    reload: checkDisk,
    cd() {}, stopped: () => false, owns: () => false, write() {},
    text: (file) => (docs.has(file) ? docs.get(file).model.getValue() : ''),
    setFontSize(px) { fontSize = px; for (const ed of [editor, side, diff]) if (ed) ed.updateOptions({ fontSize: px }); },
    focusLeft: () => { last = editor; if (editor) editor.focus(); },
    focus: () => { const ed = last === side && sideFile ? side : editor; if (ed) ed.focus(); },
    hasFocus: () => parent.contains(document.activeElement) || sideParent.contains(document.activeElement),
    run: (action) => { const ed = focusedEditor(); if (ed) { ed.focus(); ed.trigger('bajen', action); } },
    position: () => (editor && editor.getModel() ? { line: editor.getPosition().lineNumber, col: editor.getPosition().column } : null),
    // Switching to Neovim mode: everything is saved by now.
    leave() {
      active = false;
      turn++;
      sideTurn++;
      sideFile = null;
      last = editor;
      debug.stop();
      for (const file of [...docs.keys()]) drop(file);
      if (languages) languages.stop();
      current = null;
      window.bajen.setUnsaved(false);
    },
    get current() { return current; },
  };
};
