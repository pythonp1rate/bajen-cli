// BAJEN: tabs that aren't text: PDF files, notebooks and databases. Each keeps its own part of the window while it's open.

window.startPages = function (app) {
  const place = document.getElementById('page-view');
  const open = new Map(); // path -> { el, notebook }
  window.bajen.onNotebook((id, message) => { for (const p of open.values()) if (p.notebook && p.notebook.owns(id)) p.notebook.receive(message); });
  let helping = false;

  const kindOf = (path) => (path.startsWith('db:') ? 'database' : /\.pdf$/i.test(path) ? 'pdf' : /\.ipynb$/i.test(path) && app.cursorMode() ? 'notebook' : null);
  function show(f) {
    let p = open.get(f.path);
    if (!p) {
      p = { el: place.appendChild(Object.assign(document.createElement('div'), { className: 'page' })) };
      open.set(f.path, p);
      if (f.page === 'pdf') p.el.appendChild(Object.assign(document.createElement('iframe'), { src: `file://${f.path.split('/').map(encodeURIComponent).join('/')}`, title: f.path.split('/').pop() }));
      else if (f.page === 'database') app.database().fill(p.el, f.path);
      else {
        const editor = app.editor();
        p.notebook = window.createNotebook(p.el, f.path, { ...app, editor });
        if (!helping) {
          helping = true;
          editor.monaco().then((monaco) => monaco.languages.registerCompletionItemProvider('python', { triggerCharacters: ['.'], async provideCompletionItems(model, position) {
            if (model.uri.scheme !== 'bajen-cell') return { suggestions: [] };
            return { suggestions: (await Promise.all([...open.values()].filter((o) => o.notebook).map((o) => o.notebook.complete(model, position)))).flat() };
          } }));
        }
      }
    }
    for (const o of open.values()) o.el.classList.toggle('show', o === p);
  }
  function close(path) {
    const p = open.get(path);
    if (!p) return;
    open.delete(path);
    p.el.remove();
    if (p.notebook) p.notebook.close();
    if (path.startsWith('db:')) app.database().forget(path);
  }
  function rename(from, to) {
    for (const [path, p] of [...open]) {
      if (path !== from && !path.startsWith(`${from}/`)) continue;
      open.delete(path);
      const next = to + path.slice(from.length);
      open.set(next, p);
      if (p.notebook) p.notebook.moved(next);
    }
  }
  return { kindOf, show, close, rename, recolour() { for (const p of open.values()) if (p.notebook) p.notebook.recolour(); } };
};
