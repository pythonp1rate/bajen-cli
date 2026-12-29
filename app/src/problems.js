// BAJEN: the Problems list next to the terminal, and the number of errors and warnings at the bottom.
// They come from your own Neovim (its language servers and linters), for the files it has open.

window.startProblems = function ({ iconFor, openFile, root, toggle }) {
  const view = document.getElementById('problems');
  const badge = document.getElementById('problems-count');
  const status = document.getElementById('status-problems');
  const KINDS = { 1: ['error', '\uea87', 'Error'], 2: ['warning', '\uea6c', 'Warning'], 3: ['info', '\uea74', 'Info'] };
  const folded = new Set(); // files you've folded
  let list = [];
  let chosen = '';          // the problem you clicked last

  // All text goes in as plain text, never as HTML.
  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text || '';
    into.appendChild(el);
    return el;
  }

  function draw() {
    const scroll = view.scrollTop;
    view.innerHTML = '';
    if (!list.length) { add(view, 'div', 'quick-note', 'No problems found in the files that are open.'); return; }
    const files = new Map();
    for (const p of list) files.set(p.path, [...(files.get(p.path) || []), p]);
    for (const [path, problems] of files) {
      const inside = root() && path.startsWith(`${root()}/`);
      const shown = inside ? path.slice(root().length + 1) : path;
      const cut = shown.lastIndexOf('/');
      const name = shown.slice(cut + 1);
      const head = add(view, 'div', `node problem-file${folded.has(path) ? '' : ' open'}`);
      add(head, 'span', 'chev', '\u203a');
      iconFor(add(head, 'span', 'ficon'), name);
      add(head, 'span', 'fname', name);
      add(head, 'span', 'extra', cut > 0 ? shown.slice(0, cut) : '');
      add(head, 'span', 'side-count', String(problems.length));
      head.title = path;
      head.addEventListener('click', () => { if (!folded.delete(path)) folded.add(path); draw(); });
      if (folded.has(path)) continue;
      for (const p of problems) {
        const [cls, icon, label] = KINDS[p.severity];
        const key = `${path}:${p.line}:${p.col}:${p.text}`;
        const row = add(view, 'div', `node problem ${cls}${key === chosen ? ' selected' : ''}`);
        add(row, 'span', 'ficon', icon);
        add(row, 'span', 'problem-text', p.text.replace(/\s+/g, ' '));
        add(row, 'span', 'extra', `${[p.source, p.code && `(${p.code})`].filter(Boolean).join(' ')} [Ln ${p.line}, Col ${p.col}]`.trim());
        row.title = `${label}: ${p.text}`;
        row.addEventListener('click', () => { chosen = key; draw(); openFile(path, { line: p.line, col: p.col }); });
      }
    }
    view.scrollTop = scroll;
  }

  function show(problems) {
    list = problems.filter((p) => KINDS[p.severity])
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.severity - b.severity || a.line - b.line || a.col - b.col));
    const count = (severity) => list.filter((p) => p.severity === severity).length;
    const [errors, warnings] = [count(1), count(2)];
    document.getElementById('status-errors').textContent = errors;
    document.getElementById('status-warnings').textContent = warnings;
    status.classList.toggle('has-errors', errors > 0);
    status.classList.toggle('has-warnings', warnings > 0);
    status.title = `${errors} ${errors === 1 ? 'error' : 'errors'}, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'} (Ctrl+Shift+M)`;
    badge.textContent = list.length ? String(list.length) : '';
    draw();
  }

  status.addEventListener('click', toggle);
  show([]);
  return { show };
};
