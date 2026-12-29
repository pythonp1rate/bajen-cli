// BAJEN: two files side by side in BAJEN IDE. The left side is the normal editor with its tabs (renderer.js);
// this is the right side, with tabs of its own. The same file can be open on both sides: it's one text, shown twice.

window.startSplit = function ({ editor, iconFor, openLeft, addLeft, onLeft, markTab, drawCrumbs, confirmClose, changed, changedPlace }) {
  const tabsEl = document.getElementById('side-tabs');
  const crumbsEl = document.getElementById('side-crumbs');
  const files = []; // { path, el, kind: 'text' }
  let shown = null;
  let focused = false;

  const isOpen = () => files.length > 0;
  const find = (path) => files.find((f) => f.path === path);

  function label(f) {
    const name = f.path.split('/').pop();
    iconFor(f.el.querySelector('.ficon'), name);
    f.el.querySelector('.ename').textContent = name;
    f.el.title = f.path;
    markTab(f);
  }
  function addTab(path) {
    const el = document.createElement('div');
    el.className = 'etab';
    el.innerHTML = '<span class="ficon"></span><span class="ename"></span><span class="gmark"></span><button class="eclose" title="Close (Ctrl+W)">×</button>';
    const f = { path, el, kind: 'text' };
    el.addEventListener('click', (e) => (e.target.classList.contains('eclose') ? close(f.path) : open(f.path)));
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); close(f.path); } });
    files.push(f);
    tabsEl.appendChild(el);
    label(f);
    f.el.classList.toggle('modified', editor().isModified(path));
    return f;
  }
  function draw() {
    document.body.classList.toggle('has-split', isOpen());
    for (const f of files) f.el.classList.toggle('active', f.path === shown);
    drawCrumbs(crumbsEl, shown);
  }
  function focus(on) {
    on = on && isOpen();
    if (focused === on) return;
    focused = on;
    document.body.classList.toggle('split-focused', on);
    changedPlace();
  }

  async function open(path, at) {
    const f = find(path) || addTab(path);
    shown = path;
    draw();
    focus(true);
    if (!await editor().openSide(path, at)) { forget(path); return; }
    f.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    changedPlace();
  }
  // Takes the tab away without asking.
  function forget(path) {
    const i = files.findIndex((f) => f.path === path);
    if (i === -1) return;
    files[i].el.remove();
    files.splice(i, 1);
    if (shown === path) shown = null;
    editor().closeSide(path, onLeft(path));
    if (!files.length) { draw(); focus(false); editor().focus(); } else if (!shown) open(files[Math.min(i, files.length - 1)].path); else draw();
  }
  async function close(path) {
    if (!onLeft(path) && !await confirmClose(path)) return;
    forget(path);
  }
  // One side again: the tabs on the right move over to the left.
  async function join(goThere = true) {
    if (!isOpen()) return;
    const [paths, at, first] = [files.map((f) => f.path), editor().sidePosition(), shown];
    for (const p of paths) if (!onLeft(p)) addLeft(p);
    for (const f of files.splice(0)) f.el.remove();
    shown = null;
    for (const p of paths) editor().closeSide(p, true);
    draw();
    focus(false);
    if (goThere) await openLeft(first, at);
  }

  document.getElementById('side-close').addEventListener('click', () => join(false));
  document.getElementById('group-side').addEventListener('focusin', () => focus(true));
  document.getElementById('group-main').addEventListener('focusin', () => focus(false));

  return {
    open, close, join, forget, draw,
    has: (path) => !!find(path),
    get isOpen() { return isOpen(); },
    get focused() { return focused; },
    get shown() { return shown; },
    get files() { return files; },
    rename(from, to) {
      for (const f of files) {
        if (f.path !== from && !f.path.startsWith(`${from}/`)) continue;
        if (shown === f.path) shown = to + f.path.slice(from.length);
        f.path = to + f.path.slice(from.length);
        label(f);
      }
      draw();
    },
    changed(path) { const f = find(path); if (f) f.el.classList.toggle('modified', editor().isModified(path)); },
  };
};
