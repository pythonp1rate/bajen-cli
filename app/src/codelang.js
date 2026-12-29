// BAJEN: errors, suggestions, "go to definition" and so on in BAJEN IDE, from language servers (lsp.js starts them).
// CSS, HTML and JSON don't need this: Monaco knows those itself. JavaScript and TypeScript use TypeScript's own server,
// which sees your whole project and its packages.

window.startLanguages = function (monaco, { root, docs, loadHidden }) {
  // Monaco's name for a language -> [the servers for it, the name the servers use]
  const LANGUAGES = { python: [['pyright', 'ruff'], 'python'], go: [['gopls'], 'go'], shell: [['bash'], 'shellscript'], lua: [['lua'], 'lua'],
    css: [['tailwind'], 'css'], scss: [['tailwind'], 'scss'], less: [['tailwind'], 'less'], html: [['tailwind'], (file) => (/\.astro$/i.test(file) ? 'astro' : 'html')],
    javascript: [['typescript', 'tailwind'], (file) => (/\.jsx$/i.test(file) ? 'javascriptreact' : 'javascript')], typescript: [['typescript', 'tailwind'], (file) => (/\.tsx$/i.test(file) ? 'typescriptreact' : 'typescript')] };
  const servers = new Map(); // "pyright:/the/project" -> server
  const missing = new Set();
  let number = 0;

  const toRange = (r) => new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
  const fromRange = (r) => ({ start: { line: r.startLineNumber - 1, character: r.startColumn - 1 }, end: { line: r.endLineNumber - 1, character: r.endColumn - 1 } });
  const place = (model, position) => ({ textDocument: { uri: model.uri.toString() }, position: { line: position.lineNumber - 1, character: position.column - 1 } });
  const words = (c) => (Array.isArray(c) ? c.map(words).join('\n\n') : typeof c === 'string' ? c : !c ? '' : c.language ? `\`\`\`${c.language}\n${c.value}\n\`\`\`` : c.value || '');

  function settingsFor(server, section) {
    if (server.name === 'tailwind') return { tailwindCSS: { validate: true, classAttributes: ['class', 'className', 'ngClass', 'class:list'] }, editor: { tabSize: 2 } }[section] || {};
    if (server.name !== 'pyright') return null;
    const analysis = { typeCheckingMode: 'standard', autoSearchPaths: true, useLibraryCodeForTypes: true, diagnosticMode: 'openFilesOnly' };
    const python = { analysis, ...(server.python ? { pythonPath: server.python } : {}) };
    return { python, 'python.analysis': analysis }[section] || null;
  }

  async function startServer(name, project) {
    const id = `lsp-${Date.now()}-${++number}`;
    const waiting = new Map();
    let count = 0;
    const server = {
      id, name, can: {}, python: project.python, open: new Map(), alive: true,
      notify: (method, params) => server.alive && window.bajen.lspSend(id, { jsonrpc: '2.0', method, params }),
      ask: (method, params, token) => new Promise((resolve) => {
        if (!server.alive) { resolve(null); return; }
        const n = ++count;
        const done = (value) => { clearTimeout(timer); waiting.delete(n); resolve(value); };
        const timer = setTimeout(() => done(null), 20000);
        waiting.set(n, done);
        if (token) token.onCancellationRequested(() => { if (waiting.has(n)) { server.notify('$/cancelRequest', { id: n }); done(null); } });
        window.bajen.lspSend(id, { jsonrpc: '2.0', id: n, method, params });
      }),
      receive(m) {
        if (m.method === undefined) { const done = waiting.get(m.id); if (done) done(m.error ? null : m.result); return; }
        if (m.method === 'textDocument/publishDiagnostics') { showProblems(server, m.params); return; }
        if (m.id === undefined) return;
        const result = m.method === 'workspace/configuration' ? m.params.items.map((i) => settingsFor(server, i.section))
          : m.method === 'workspace/workspaceFolders' ? [folder] : null;
        window.bajen.lspSend(id, { jsonrpc: '2.0', id: m.id, result });
      },
      end() {
        server.alive = false;
        for (const done of [...waiting.values()]) done(null);
        for (const model of server.open.keys()) if (!model.isDisposed()) monaco.editor.setModelMarkers(model, name, []);
        server.open.clear();
      },
    };
    const uri = monaco.Uri.file(project.root).toString();
    const folder = { uri, name: project.root.split('/').pop() };
    byId.set(id, server);
    const res = await window.bajen.lspStart(id, name, project.root);
    if (res.error) { missing.add(name); server.alive = false; return server; }
    const markup = ['markdown', 'plaintext'];
    const answer = await server.ask('initialize', {
      processId: res.pid, rootUri: uri, rootPath: project.root, workspaceFolders: [folder],
      ...(name === 'typescript' ? { initializationOptions: { hostInfo: 'bajen', tsserver: { fallbackPath: res.tsserver }, preferences: { includeCompletionsForModuleExports: true, includePackageJsonAutoImports: 'auto' } } } : {}),
      capabilities: {
        workspace: { configuration: true, workspaceFolders: true, workspaceEdit: { documentChanges: true } },
        textDocument: {
          synchronization: { didSave: true },
          publishDiagnostics: { tagSupport: { valueSet: [1, 2] } },
          completion: { completionItem: { snippetSupport: true, documentationFormat: markup, resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] } }, contextSupport: true },
          hover: { contentFormat: markup }, signatureHelp: { signatureInformation: { documentationFormat: markup, parameterInformation: { labelOffsetSupport: true } } },
          definition: { linkSupport: true }, references: {}, rename: { prepareSupport: false }, formatting: {}, documentHighlight: {}, colorProvider: {},
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
        },
      },
    });
    server.can = (answer && answer.capabilities) || {};
    server.notify('initialized', {});
    server.notify('workspace/didChangeConfiguration', { settings: { python: settingsFor(server, 'python') } });
    return server;
  }

  const byId = new Map();
  window.bajen.onLsp((id, message) => { const s = byId.get(id); if (s) s.receive(message); });
  window.bajen.onLspEnded((id) => {
    const s = byId.get(id);
    if (!s) return;
    s.end();
    byId.delete(id);
    for (const [key, promise] of servers) promise.then((server) => { if (server === s) servers.delete(key); });
  });

  function showProblems(server, { uri, diagnostics }) {
    const model = monaco.editor.getModel(monaco.Uri.parse(uri));
    if (!model || !server.open.has(model)) return;
    const S = monaco.MarkerSeverity;
    monaco.editor.setModelMarkers(model, server.name, diagnostics.map((d) => ({
      ...toRange(d.range), message: d.message, source: d.source, tags: d.tags,
      code: d.code === undefined ? undefined : String(d.code),
      severity: { 1: S.Error, 2: S.Warning, 3: S.Info, 4: S.Hint }[d.severity || 1],
    })));
  }

  // Every server that has this file open.
  const of = (model, can) => [...byId.values()].filter((s) => s.open.has(model) && s.can[can]);
  // What you typed last must have arrived before a question about it.
  function sync(server, model) {
    const known = server.open.get(model);
    const version = model.getVersionId();
    if (known === undefined || known === version) return;
    server.open.set(model, version);
    server.notify('textDocument/didChange', { textDocument: { uri: model.uri.toString(), version }, contentChanges: [{ text: model.getValue() }] });
  }
  async function askAll(model, can, method, params, token, only = () => true) {
    const out = await Promise.all(of(model, can).filter(only).map(async (s) => { sync(s, model); return [s, await s.ask(method, params, token)]; }));
    return out.filter(([, value]) => value);
  }

  const colours = new Map(); // language -> makes Monaco ask for the colours again

  // Tell the servers about a file you opened.
  async function open(model, file) {
    const language = LANGUAGES[model.getLanguageId()];
    if (!language) return;
    for (const name of language[0]) {
      if (missing.has(name)) continue;
      const project = await window.bajen.lspWhere(name, file, root());
      if (!project.root) continue; // it doesn't use this
      const key = `${name}:${project.root}`;
      if (!servers.has(key)) servers.set(key, startServer(name, project));
      const server = await servers.get(key);
      if (!server.alive || model.isDisposed() || server.open.has(model)) continue;
      server.open.set(model, model.getVersionId());
      server.notify('textDocument/didOpen', { textDocument: { uri: model.uri.toString(), languageId: typeof language[1] === 'function' ? language[1](file) : language[1], version: model.getVersionId(), text: model.getValue() } });
      if (name === 'tailwind') colours.get(model.getLanguageId())(); // the server wasn't ready the first time Monaco asked
      let timer = null;
      const changes = model.onDidChangeContent(() => { clearTimeout(timer); timer = setTimeout(() => !model.isDisposed() && sync(server, model), 200); });
      model.onWillDispose(() => {
        clearTimeout(timer);
        changes.dispose();
        if (server.open.delete(model)) server.notify('textDocument/didClose', { textDocument: { uri: model.uri.toString() } });
      });
    }
  }
  function saved(model) {
    for (const s of byId.values()) if (s.open.has(model)) { sync(s, model); s.notify('textDocument/didSave', { textDocument: { uri: model.uri.toString() } }); }
  }

  // ---------- what Monaco asks for ----------
  const L = monaco.languages;
  const KINDS = [, 'Text', 'Method', 'Function', 'Constructor', 'Field', 'Variable', 'Class', 'Interface', 'Module', 'Property', 'Unit', 'Value', 'Enum',
    'Keyword', 'Snippet', 'Color', 'File', 'Reference', 'Folder', 'EnumMember', 'Constant', 'Struct', 'Event', 'Operator', 'TypeParameter'];
  const edits = (list) => (list || []).map((e) => ({ range: toRange(e.range), text: e.newText }));
  const markdown = (text) => ({ value: words(text) });
  // Places in files that aren't open: Monaco needs their text to show them.
  async function places(answers) {
    const list = answers.flatMap(([, v]) => (Array.isArray(v) ? v : [v])).map((l) => ({ uri: monaco.Uri.parse(l.targetUri || l.uri), range: toRange(l.targetSelectionRange || l.range) }));
    await Promise.all([...new Set(list.map((l) => l.uri.path))].slice(0, 60).map(loadHidden));
    return list.filter((l) => monaco.editor.getModel(l.uri));
  }

  for (const language of Object.keys(LANGUAGES)) {
    L.registerCompletionItemProvider(language, {
      triggerCharacters: ['.', '[', '"', "'", ':', '/', '$', '`', ' ', '-', '!'],
      async provideCompletionItems(model, position, context, token) {
        const word = model.getWordUntilPosition(position);
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, position.column);
        const answers = await askAll(model, 'completionProvider', 'textDocument/completion',
          { ...place(model, position), context: { triggerKind: context.triggerKind + 1, triggerCharacter: context.triggerCharacter } }, token,
          (s) => context.triggerKind !== 1 || (s.can.completionProvider.triggerCharacters || []).includes(context.triggerCharacter));
        const suggestions = answers.flatMap(([server, value]) => (Array.isArray(value) ? value : value.items || []).map((item) => {
          const e = item.textEdit;
          return {
            label: item.labelDetails ? { label: item.label, ...item.labelDetails } : item.label,
            kind: L.CompletionItemKind[KINDS[item.kind] || 'Text'], detail: item.detail, documentation: item.documentation && (item.kind === 16 ? words(item.documentation) : markdown(item.documentation)), // a colour shows as a little square
            insertText: (e && e.newText) || item.insertText || item.label, range: e ? toRange(e.range || e.replace) : range,
            insertTextRules: item.insertTextFormat === 2 ? L.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
            sortText: item.sortText, filterText: item.filterText, preselect: item.preselect, commitCharacters: item.commitCharacters,
            additionalTextEdits: edits(item.additionalTextEdits), bajen: { server, item },
          };
        }));
        return { suggestions, incomplete: answers.some(([, v]) => v.isIncomplete) };
      },
      async resolveCompletionItem(s, token) {
        if (!s.bajen || !(s.bajen.server.can.completionProvider || {}).resolveProvider) return s;
        const item = await s.bajen.server.ask('completionItem/resolve', s.bajen.item, token);
        if (item) Object.assign(s, { detail: item.detail || s.detail, documentation: item.documentation && s.bajen.item.kind !== 16 ? markdown(item.documentation) : s.documentation, additionalTextEdits: item.additionalTextEdits ? edits(item.additionalTextEdits) : s.additionalTextEdits });
        return s;
      },
    });
    if (LANGUAGES[language][0].includes('tailwind')) {
      let given = null;
      const provider = {
        async provideDocumentColors(model, token) {
          return (await askAll(model, 'colorProvider', 'textDocument/documentColor', { textDocument: { uri: model.uri.toString() } }, token)).flatMap(([, list]) => list.map((c) => ({ color: c.color, range: toRange(c.range) })));
        },
        async provideColorPresentations(model, { color, range }, token) {
          return (await askAll(model, 'colorProvider', 'textDocument/colorPresentation', { textDocument: { uri: model.uri.toString() }, color, range: fromRange(range) }, token))
            .flatMap(([, list]) => list.map((p) => ({ label: p.label, textEdit: p.textEdit && { range: toRange(p.textEdit.range), text: p.textEdit.newText } })));
        },
      };
      colours.set(language, () => { if (given) given.dispose(); given = L.registerColorProvider(language, provider); });
      colours.get(language)();
    }
    L.registerHoverProvider(language, {
      async provideHover(model, position, token) {
        const answers = await askAll(model, 'hoverProvider', 'textDocument/hover', place(model, position), token);
        if (!answers.length) return null;
        return { contents: answers.map(([, h]) => markdown(h.contents)), range: answers[0][1].range && toRange(answers[0][1].range) };
      },
    });
    L.registerSignatureHelpProvider(language, {
      signatureHelpTriggerCharacters: ['(', ','],
      async provideSignatureHelp(model, position, token) {
        const [first] = await askAll(model, 'signatureHelpProvider', 'textDocument/signatureHelp', place(model, position), token);
        if (!first) return null;
        const v = first[1];
        return {
          value: {
            activeSignature: v.activeSignature || 0, activeParameter: v.activeParameter || 0,
            signatures: v.signatures.map((s) => ({ ...s, documentation: s.documentation && markdown(s.documentation), parameters: (s.parameters || []).map((p) => ({ ...p, documentation: p.documentation && markdown(p.documentation) })) })),
          },
          dispose() {},
        };
      },
    });
    L.registerDefinitionProvider(language, { provideDefinition: async (model, position, token) => places(await askAll(model, 'definitionProvider', 'textDocument/definition', place(model, position), token)) });
    L.registerReferenceProvider(language, { provideReferences: async (model, position, context, token) => places(await askAll(model, 'referencesProvider', 'textDocument/references', { ...place(model, position), context }, token)) });
    L.registerDocumentHighlightProvider(language, {
      provideDocumentHighlights: async (model, position, token) => (await askAll(model, 'documentHighlightProvider', 'textDocument/documentHighlight', place(model, position), token))
        .flatMap(([, list]) => list.map((h) => ({ range: toRange(h.range), kind: (h.kind || 1) - 1 }))),
    });
    L.registerDocumentSymbolProvider(language, {
      async provideDocumentSymbols(model, token) {
        const turn = (s) => {
          const range = toRange(s.range || s.location.range);
          return { name: s.name, detail: s.detail || '', kind: s.kind - 1, tags: [], range, selectionRange: s.selectionRange ? toRange(s.selectionRange) : range, children: (s.children || []).map(turn) };
        };
        return (await askAll(model, 'documentSymbolProvider', 'textDocument/documentSymbol', { textDocument: { uri: model.uri.toString() } }, token)).flatMap(([, list]) => list.map(turn));
      },
    });
    L.registerRenameProvider(language, {
      async provideRenameEdits(model, position, newName, token) {
        const [first] = await askAll(model, 'renameProvider', 'textDocument/rename', { ...place(model, position), newName }, token);
        if (!first) return { edits: [], rejectReason: "This can't be renamed" };
        const v = first[1];
        const perFile = v.documentChanges ? v.documentChanges.filter((c) => c.edits).map((c) => [c.textDocument.uri, c.edits]) : Object.entries(v.changes || {});
        for (const [uri] of perFile) await loadHidden(monaco.Uri.parse(uri).path);
        return { edits: perFile.flatMap(([uri, list]) => edits(list).map((textEdit) => ({ resource: monaco.Uri.parse(uri), textEdit, versionId: undefined }))) };
      },
    });
    if (!['javascript', 'typescript', 'css', 'scss', 'less', 'html'].includes(language)) L.registerDocumentFormattingEditProvider(language, { // Prettier has those (codeeditor.js)
      async provideDocumentFormattingEdits(model, options, token) {
        const [first] = await askAll(model, 'documentFormattingProvider', 'textDocument/formatting', { textDocument: { uri: model.uri.toString() }, options }, token);
        return first ? edits(first[1]) : [];
      },
    });
  }

  function stop() {
    for (const s of byId.values()) { window.bajen.lspStop(s.id); s.end(); }
    byId.clear();
    servers.clear();
    missing.clear(); // you may have installed one meanwhile
  }
  return { open, saved, stop };
};
