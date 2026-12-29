// BAJEN: debugging Python in BAJEN IDE. Click left of a line number to stop there, press F5, and look at what's in
// the variables. debugpy does the work (the same one your Neovim uses); this file talks to it and draws what it says.

window.startDebug = function ({ toast, root, openFile, saveAll, runInTerminal, showSide }) {
  const view = document.getElementById('debug-view');
  const bar = document.getElementById('debug-bar');
  const ICON = { go: '\uead3', next: '\ueacf', pause: '\uead1', over: '\uead6', into: '\uead4', out: '\uead5', again: '\uead2', stop: '\uead7', dot: '\uea71', arrow: '\ueb8b', close: '\uea76' };
  let monaco = null;
  let shownFile = () => null;
  const editors = [];
  const models = new Map();  // path -> the open text
  const breaks = new Map();  // path -> [line numbers], kept while the file is closed too
  const drawn = new Map();   // path -> the marks on the open text
  const open = new Set(['0']); // unfolded variables
  let s = null;              // the session that's running
  let args = '';
  let lastRun = null;

  // ---------- where to stop ----------
  const lines = (path) => breaks.get(path) || [];
  function draw(path) {
    const model = models.get(path);
    if (model && !model.isDisposed()) {
      const last = model.getLineCount();
      const marks = lines(path).map((line) => ({
        range: new monaco.Range(Math.min(line, last), 1, Math.min(line, last), 1),
        options: { glyphMarginClassName: 'debug-dot', glyphMarginHoverMessage: { value: 'Stops here. Click to remove' }, stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges },
      }));
      const at = s && s.at;
      const paused = at && at.path === path ? [{ range: new monaco.Range(at.line, 1, at.line, 1), options: { isWholeLine: true, className: 'debug-line', glyphMarginClassName: 'debug-arrow' } }] : [];
      const old = drawn.get(path) || { dots: [], arrow: [] };
      drawn.set(path, { dots: model.deltaDecorations(old.dots, marks), arrow: model.deltaDecorations(old.arrow, paused) });
    }
  }
  function setLines(path, list) {
    if (list.length) breaks.set(path, [...new Set(list)].sort((a, b) => a - b)); else breaks.delete(path);
    draw(path);
    drawView();
    if (s && s.ready) sendBreaks(path);
  }
  function toggle(path, line) {
    if (!path || !/\.pyw?$/i.test(path)) { toast('Debugging works for Python files'); return; }
    setLines(path, lines(path).includes(line) ? lines(path).filter((l) => l !== line) : [...lines(path), line]);
  }
  // The marks follow their lines while you type: read back where they are now.
  function textChanged(path, model) {
    if (!breaks.has(path) || !drawn.has(path)) return;
    const now = drawn.get(path).dots.map((id) => model.getDecorationRange(id)).filter(Boolean).map((r) => r.startLineNumber);
    if (now.join() !== lines(path).join()) setLines(path, now);
  }
  function watch(ed) {
    editors.push(ed);
    const GUTTER = monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN;
    const hint = ed.createDecorationsCollection();
    const pathHere = () => [...models].find(([, m]) => m === ed.getModel())?.[0];
    ed.onMouseDown((e) => { if (e.target.type !== GUTTER || !e.event.leftButton) return; hint.clear(); toggle(pathHere(), e.target.position.lineNumber); });
    ed.onMouseMove((e) => {
      const path = e.target.type === GUTTER && pathHere();
      const line = path && /\.pyw?$/i.test(path) && e.target.position.lineNumber;
      hint.set(line && !lines(path).includes(line) ? [{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: 'debug-dot hint' } }] : []);
    });
    ed.onMouseLeave(() => hint.clear());
  }

  // ---------- talking to debugpy ----------
  let number = 0;
  window.bajen.onLsp((id, m) => {
    if (!s || s.id !== id) return;
    if (m.type === 'response') { const done = s.waiting.get(m.request_seq); s.waiting.delete(m.request_seq); if (done) done(m); }
    else if (m.type === 'event') onEvent(s, m.event, m.body || {});
    else if (m.type === 'request') onRequest(s, m);
  });
  window.bajen.onLspEnded((id) => { if (s && s.id === id) finished(s); });

  function ask(session, command, params = {}) {
    return new Promise((resolve) => {
      if (s !== session) { resolve({ success: false }); return; }
      const seq = ++session.seq;
      session.waiting.set(seq, resolve);
      window.bajen.lspSend(session.id, { seq, type: 'request', command, arguments: params });
    });
  }
  function sendBreaks(path) {
    return ask(s, 'setBreakpoints', { source: { path }, breakpoints: lines(path).map((line) => ({ line })) });
  }

  // "--name 'Snow Day'" -> ["--name", "Snow Day"]
  const splitArgs = (text) => (text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || []).map((w) => w.replace(/"([^"]*)"|'([^']*)'/g, '$1$2'));

  let starting = false;
  // "test" is { target, dir, python }: that one test, with pytest, instead of the file itself.
  async function start(file = shownFile(), test = null) {
    if (starting) return;
    if (!file || !/\.pyw?$/i.test(file)) { toast('Open the Python file you want to run first'); return; }
    starting = true;
    try {
      if (s) await stop();
      const failed = await saveAll();
      if (failed) { toast(`Couldn't save ${failed}`); return; }
      const folder = test ? test.dir : root() && file.startsWith(`${root()}/`) ? root() : file.slice(0, file.lastIndexOf('/'));
      const { python } = test || await window.bajen.lspWhere('pyright', file, folder);
      const id = `debug-${Date.now()}-${++number}`;
      const session = { id, file, seq: 0, waiting: new Map(), ready: false, thread: null, at: null, stack: [], scopes: [], kids: new Map(), frame: null, why: '' };
      s = session;
      lastRun = [file, test];
      const res = await window.bajen.lspStart(id, 'debugpy', folder);
      if (res.error) { s = null; toast("debugpy isn't installed: type :MasonInstall debugpy in Neovim mode"); return; }
      drawAll();
      showSide('debug');
      const hello = await ask(session, 'initialize', { clientID: 'bajen', adapterID: 'python', pathFormat: 'path', linesStartAt1: true, columnsStartAt1: true, supportsRunInTerminalRequest: true, supportsVariableType: true });
      if (!hello.success) return;
      // The answer to this one comes when the program has started; onEvent does the steps in between.
      ask(session, 'launch', { type: 'python', request: 'launch', ...(test ? { module: 'pytest', args: ['-q', test.target] } : { program: file, args: splitArgs(args) }), cwd: folder, console: 'integratedTerminal', justMyCode: true, python: [python || 'python3'] }).then((answer) => {
        if (s !== session || answer.success) return;
        toast(`It didn't start: ${answer.message || 'no answer from Python'}`);
        stop();
      });
    } finally { starting = false; }
  }

  async function onRequest(session, m) {
    let ok = false;
    if (m.command === 'runInTerminal') ok = runInTerminal({ args: m.arguments.args, cwd: m.arguments.cwd, env: m.arguments.env || {}, name: session.file.split('/').pop() });
    window.bajen.lspSend(session.id, { seq: ++session.seq, type: 'response', request_seq: m.seq, command: m.command, success: ok, body: {} });
  }

  async function onEvent(session, event, body) {
    if (event === 'initialized') {
      await Promise.all([...breaks.keys()].map((path) => sendBreaks(path)));
      await ask(session, 'setExceptionBreakpoints', { filters: ['uncaught'] });
      if (s !== session) return;
      session.ready = true;
      await ask(session, 'configurationDone');
    } else if (event === 'stopped') {
      session.thread = body.threadId;
      session.why = body.reason === 'exception' ? [body.text, body.description].filter(Boolean).join(': ') || 'An error' : '';
      const res = await ask(session, 'stackTrace', { threadId: body.threadId, levels: 50 });
      if (s !== session || !res.success) return;
      session.stack = res.body.stackFrames;
      await showFrame(session, session.stack.find((f) => f.source && f.source.path && f.presentationHint !== 'subtle') || session.stack[0]);
    } else if (event === 'continued') running(session);
    else if (event === 'terminated' || event === 'exited') stop(session);
  }

  async function showFrame(session, frame) {
    if (!frame) return;
    session.frame = frame;
    session.kids.clear();
    const before = session.at;
    session.at = frame.source && frame.source.path ? { path: frame.source.path, line: frame.line } : null;
    if (before) draw(before.path);
    const res = await ask(session, 'scopes', { frameId: frame.id });
    if (s !== session || session.frame !== frame) return;
    session.scopes = res.success ? res.body.scopes : [];
    const first = session.scopes[0];
    if (first) await children(session, first.variablesReference);
    if (s !== session || session.frame !== frame) return;
    if (session.at) {
      await openFile(session.at.path, { line: session.at.line, col: 1 });
      if (s === session && session.at) draw(session.at.path);
    }
    drawAll();
  }
  async function children(session, ref) {
    if (session.kids.has(ref)) return;
    const res = await ask(session, 'variables', { variablesReference: ref });
    if (s === session) session.kids.set(ref, res.success ? res.body.variables : []);
  }
  function running(session) {
    const { at } = session;
    Object.assign(session, { at: null, stack: [], scopes: [], frame: null, why: '' });
    session.kids.clear();
    if (at) draw(at.path);
    drawAll();
  }

  function finished(session) {
    if (s !== session) return;
    s = null;
    for (const done of session.waiting.values()) done({ success: false });
    if (session.at) draw(session.at.path);
    window.bajen.lspStop(session.id);
    drawAll();
  }
  async function stop(session = s) {
    if (!session || s !== session || session.ending) return;
    session.ending = true;
    await Promise.race([ask(session, 'disconnect', { terminateDebuggee: true }), new Promise((r) => setTimeout(r, 1500))]);
    finished(session);
  }
  async function move(command) {
    if (!s || !s.at && !s.frame) return;
    const session = s;
    const { thread } = session;
    running(session); // before asking: the next "stopped" can come right away
    const res = await ask(session, command, { threadId: thread });
    if (!res.success && res.message) toast(res.message);
  }
  async function pause() {
    if (!s) return;
    const res = await ask(s, 'threads');
    if (res.success && res.body.threads[0]) ask(s, 'pause', { threadId: res.body.threads[0].id });
  }
  const goOn = () => (s ? (s.frame ? move('continue') : null) : start());
  const again = () => (lastRun ? start(...lastRun) : start());

  // ---------- what you see ----------
  const BUTTONS = () => [
    s.frame ? ['next', 'Continue (F5)', goOn] : ['pause', 'Pause', pause],
    ['over', 'Step over: the next line (F10)', () => move('next'), !s.frame], ['into', 'Step into the function (F11)', () => move('stepIn'), !s.frame],
    ['out', 'Step out of the function (Shift+F11)', () => move('stepOut'), !s.frame], ['again', 'Start again (Ctrl+Shift+F5)', again], ['stop', 'Stop (Shift+F5)', () => stop()],
  ];
  function drawBar() {
    document.body.classList.toggle('debugging', !!s);
    bar.innerHTML = '';
    if (!s) return;
    for (const [icon, title, run, off] of BUTTONS()) {
      const b = document.createElement('button');
      Object.assign(b, { textContent: ICON[icon], title, className: icon, disabled: !!off });
      b.setAttribute('aria-label', title);
      b.addEventListener('mousedown', (e) => e.preventDefault()); // stay in the editor
      b.addEventListener('click', () => run());
      bar.appendChild(b);
    }
  }
  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text || '';
    into.appendChild(el);
    return el;
  }
  function row(depth, { fold, isOpen, cls = '', click, tip }) {
    const el = add(view, 'div', `node ${cls}${isOpen ? ' open' : ''}`);
    el.style.paddingLeft = `${4 + depth * 14}px`;
    add(el, 'span', 'chev', fold ? '\u203a' : '');
    if (tip) el.title = tip;
    if (click) el.addEventListener('click', click);
    return el;
  }
  const heading = (text) => add(row(0, { cls: 'section' }), 'span', 'fname', text);
  const note = (text) => add(row(1, { cls: 'note' }), 'span', 'fname', text);

  function variable(v, depth, key) {
    const has = v.variablesReference > 0;
    const isOpen = has && open.has(key);
    const el = row(depth, { fold: has, isOpen, cls: 'variable', tip: `${v.name}${v.type ? ` (${v.type})` : ''} = ${v.value}`, click: has && (async () => {
      if (!open.delete(key)) { open.add(key); await children(s, v.variablesReference); }
      drawView();
    }) });
    add(el, 'span', 'vname', v.name);
    add(el, 'span', 'vvalue', v.value);
    if (isOpen) fill(v.variablesReference, depth + 1, key);
  }
  function fill(ref, depth, key) {
    const list = s.kids.get(ref);
    if (!list) { // unfolded before, not fetched since the last stop
      const session = s;
      children(session, ref).then(() => s === session && drawView());
      return;
    }
    const plain = list.filter((v) => !/^(special|function|class) variables$/.test(v.name)); // Python's own things
    if (!plain.length) note('Nothing here');
    for (const v of plain.slice(0, 300)) variable(v, depth, `${key}/${v.name}`);
  }

  function drawView() {
    if (!view.offsetParent) return; // drawn when the view is shown
    const inField = document.activeElement && document.activeElement.id === 'debug-args';
    const scroll = view.scrollTop;
    view.innerHTML = '';
    if (!s) {
      const top = add(view, 'div', 'debug-start');
      const file = shownFile();
      const python = file && /\.pyw?$/i.test(file);
      const b = add(top, 'button', 'wide-button', python ? `Run ${file.split('/').pop()}` : 'Open a Python file to run it');
      b.disabled = !python;
      b.title = 'Runs the file and stops at your red dots (F5)';
      b.addEventListener('click', () => start());
      const input = Object.assign(add(top, 'input', 'name-input'), { id: 'debug-args', value: args, placeholder: 'Extra words for the program', spellcheck: false, title: 'What you would type after the file name in the terminal. Can be empty' });
      input.addEventListener('input', () => { args = input.value; });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
      if (inField) input.focus();
    } else {
      if (s.why) add(view, 'div', 'debug-why', s.why);
      heading('VARIABLES');
      if (!s.frame) note('The program is running\u2026');
      s.scopes.forEach((scope, i) => {
        const key = String(i);
        const isOpen = open.has(key);
        const el = row(1, { fold: true, isOpen, click: async () => { if (!open.delete(key)) { open.add(key); await children(s, scope.variablesReference); } drawView(); } });
        add(el, 'span', 'fname', scope.name);
        if (isOpen) fill(scope.variablesReference, 2, key);
      });
      if (s.stack.length) {
        heading('HOW IT GOT HERE');
        const session = s;
        for (const f of s.stack) {
          const el = row(1, { cls: f === s.frame ? 'selected' : '', click: () => showFrame(session, f) });
          add(el, 'span', 'fname', f.name);
          add(el, 'span', 'right', `${f.source && f.source.path ? f.source.path.split('/').pop() : ''}:${f.line}`);
        }
      }
    }
    heading('STOPS AT');
    if (!breaks.size) note('Click left of a line number to stop there');
    for (const [path, list] of breaks) for (const line of list) {
      const el = row(1, { tip: path, click: () => openFile(path, { line, col: 1 }) });
      add(el, 'span', 'debug-dot-small');
      add(el, 'span', 'fname', path.split('/').pop());
      add(el, 'span', 'right', String(line));
      const b = add(el, 'button', 'row-button', ICON.close);
      b.title = 'Remove';
      b.setAttribute('aria-label', `Remove ${path.split('/').pop()} line ${line}`);
      b.addEventListener('click', (e) => { e.stopPropagation(); setLines(path, lines(path).filter((l) => l !== line)); });
    }
    view.scrollTop = scroll;
  }
  function drawAll() { drawBar(); drawView(); }

  return {
    // codeeditor.js calls these
    start(m, { path }) {
      monaco = m;
      shownFile = path;
      // Point at a variable while the program is stopped to see what's in it.
      monaco.languages.registerHoverProvider('python', { async provideHover(model, position) {
        if (!s || !s.frame) return null;
        const line = model.getLineContent(position.lineNumber);
        const word = model.getWordAtPosition(position);
        if (!word) return null;
        const name = (line.slice(0, word.startColumn - 1).match(/[\w.]*$/) || [''])[0] + word.word;
        const res = await ask(s, 'evaluate', { expression: name, frameId: s.frame.id, context: 'hover' });
        if (!res.success || !res.body.result) return null;
        return { contents: [{ value: `\`\`\`python\n${name} = ${res.body.result.slice(0, 2000)}\n\`\`\`` }] };
      } });
    },
    watch, textChanged, stop,
    opened(path, model) { models.set(path, model); draw(path); drawView(); },
    closed(path) { models.delete(path); drawn.delete(path); },
    // renderer.js calls these
    run: () => start(), runTest: (test) => start(test.file, test), goOn, again, over: () => move('next'), into: () => move('stepIn'), out: () => move('stepOut'),
    toggleHere() {
      const ed = editors.find((o) => o.hasTextFocus()) || editors[0];
      if (ed && ed.getModel()) toggle([...models].find(([, m]) => m === ed.getModel())?.[0], ed.getPosition().lineNumber);
    },
    drawView,
    get on() { return !!s; },
    get paused() { return !!(s && s.frame); },
    saved: (folder) => Object.fromEntries([...breaks].filter(([p]) => p.startsWith(`${folder}/`))),
    restore(list) {
      if (!list || typeof list !== 'object') return;
      for (const [path, l] of Object.entries(list)) if (Array.isArray(l) && !breaks.has(path)) { breaks.set(path, l.filter((n) => Number.isInteger(n) && n > 0)); draw(path); }
      drawView();
    },
    rename(from, to) {
      for (const [path, list] of [...breaks]) if (path === from || path.startsWith(`${from}/`)) { breaks.delete(path); breaks.set(to + path.slice(from.length), list); draw(to + path.slice(from.length)); }
      drawView();
    },
  };
};
