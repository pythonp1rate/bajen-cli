// BAJEN: finding things in the explorer's folder. Ctrl+P opens a file by name, Ctrl+Shift+P (or a > in the same box)
// lists everything BAJEN can do, and the Search view (Ctrl+Shift+F) searches and replaces text in all files.
// search.js does the looking and replacing.

window.startFinder = function ({ iconFor, openFile, root, openPaths, commands, ask, toast, unsaved, settle, reload }) {
  // All text goes in as plain text, never as HTML.
  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text || '';
    into.appendChild(el);
    return el;
  }
  function fileParts(into, file) {
    const cut = file.lastIndexOf('/');
    const name = file.slice(cut + 1);
    iconFor(add(into, 'span', 'ficon'), name);
    add(into, 'span', 'fname', name);
    add(into, 'span', 'extra', cut > 0 ? file.slice(0, cut) : '');
  }

  // ---------- Ctrl+P: open a file by name ----------
  const box = document.getElementById('quick-open');
  const input = document.getElementById('quick-input');
  const listEl = document.getElementById('quick-list');
  let files = null;    // [{ file, low, name }], null while loading
  let message = '';
  let shown = [];
  let chosen = 0;
  const usualHint = input.placeholder;
  let before = null;   // what had the focus, to give it back
  let turn = 0;

  // Are the letters of q in text, in that order?
  function inOrder(text, q) {
    let at = -1;
    for (const c of q) {
      at = text.indexOf(c, at + 1);
      if (at === -1) return false;
    }
    return true;
  }
  function score(f, q) {
    const s = f.name === q ? 1000 : f.name.startsWith(q) ? 800 : f.name.includes(q) ? 600 : f.low.includes(q) ? 400
      : inOrder(f.name, q) ? 200 : inOrder(f.low, q) ? 100 : -1;
    return s < 0 ? s : s - Math.min(90, f.low.length / 3); // shorter paths first
  }

  // The command palette: every word you type must be somewhere in the name.
  function drawCommands() {
    const words = input.value.slice(1).toLowerCase().split(/\s+/).filter(Boolean);
    shown = commands().filter((c) => words.every((w) => c.name.toLowerCase().includes(w)));
    if (words.length) shown.sort((a, b) => b.name.toLowerCase().startsWith(words[0]) - a.name.toLowerCase().startsWith(words[0]));
    chosen = 0;
    shown.forEach((c, i) => {
      const row = add(listEl, 'div', 'node');
      add(row, 'span', 'fname', c.name);
      add(row, 'span', 'right', c.keys);
      row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
    });
    if (!shown.length) add(listEl, 'div', 'quick-note', 'Nothing with that name');
    mark();
  }

  // ---------- choosing from a list, with a look at each one while you go through it (themes) ----------
  let choice = null;   // { hint, items, current, show(item), pick(item), cancel() }, or search(words) instead of items
  let choiceTimer = null;
  function drawChoice() {
    const mine = choice;
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const fill = (items, note) => {
      listEl.innerHTML = '';
      shown = items;
      const now = !words.length && mine.current !== undefined ? items.findIndex((t) => t.id === mine.current) : -1;
      chosen = now >= 0 ? now : 0;
      items.forEach((t, i) => {
        const row = add(listEl, 'div', 'node');
        add(row, 'span', 'fname', t.name);
        add(row, 'span', 'extra', t.from || '');
        add(row, 'span', 'right', t.right || '');
        row.title = t.from || t.name;
        row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      });
      if (note || !items.length) add(listEl, 'div', 'quick-note', note || 'Nothing with that name');
      mark();
    };
    if (!mine.search) { fill(mine.items.filter((t) => words.every((w) => `${t.name} ${t.from || ''} ${t.right || ''}`.toLowerCase().includes(w)))); return; }
    clearTimeout(choiceTimer);
    fill([], 'Searching\u2026');
    choiceTimer = setTimeout(async () => {
      const asked = input.value;
      const res = await mine.search(asked.trim());
      if (choice === mine && input.value === asked) fill(res.items || [], res.error);
    }, 300);
  }
  function choose(next) {
    hideQuick();
    before = document.activeElement;
    turn++;
    choice = next;
    input.value = '';
    input.placeholder = next.hint;
    box.classList.add('show');
    input.focus();
    drawQuick();
  }

  function drawQuick() {
    if (choice) { drawChoice(); return; }
    if (input.value.startsWith('>')) { listEl.innerHTML = ''; drawCommands(); return; }
    const q = input.value.toLowerCase().replace(/\s+/g, '');
    listEl.innerHTML = '';
    shown = [];
    if (!files) { add(listEl, 'div', 'quick-note', message || 'Loading…'); return; }
    if (q) {
      shown = files.map((f) => [score(f, q), f.file]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).slice(0, 50).map(([, file]) => file);
    } else {
      const open = openPaths();
      shown = [...open, ...files.map((f) => f.file).filter((f) => !open.includes(f)).slice(0, 50)].slice(0, 50);
    }
    chosen = 0;
    shown.forEach((file, i) => {
      const row = add(listEl, 'div', 'node');
      fileParts(row, file);
      row.title = file;
      row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
    });
    if (!shown.length) add(listEl, 'div', 'quick-note', 'No file with that name');
    if (message) add(listEl, 'div', 'quick-note', message);
    mark();
  }
  function mark() {
    [...listEl.querySelectorAll('.node')].forEach((row, i) => {
      row.classList.toggle('selected', i === chosen);
      if (i === chosen) row.scrollIntoView({ block: 'nearest' });
    });
    if (choice && choice.show && shown[chosen]) choice.show(shown[chosen]);
  }
  function hideQuick(giveBack = true) {
    if (!box.classList.contains('show')) return;
    turn++;
    box.classList.remove('show');
    input.placeholder = usualHint;
    const left = choice;
    choice = null;
    if (left && left.cancel) left.cancel();
    if (giveBack && before && before.isConnected) before.focus();
  }
  function pick(i) {
    const file = shown[i];
    if (!file) return;
    const mine = choice;
    choice = null; // chosen, not cancelled
    hideQuick();
    if (mine) { mine.pick(file); return; }
    if (file.run) { file.run(); return; }
    openFile(`${root()}/${file}`);
  }
  // "start" is '>' for the command palette.
  async function quickOpen(start = '') {
    if (box.classList.contains('show')) {
      const same = input.value.startsWith('>') === (start === '>');
      hideQuick();
      if (same) return;
    }
    if (!root()) return;
    before = document.activeElement;
    const mine = ++turn;
    files = null;
    message = '';
    input.value = start;
    box.classList.add('show');
    input.focus();
    drawQuick();
    const res = await window.bajen.findFiles(root());
    if (mine !== turn) return;
    const typing = input.value.startsWith('>');
    if (res.error) message = res.error;
    else {
      files = res.files.map((file) => ({ file, low: file.toLowerCase(), name: file.slice(file.lastIndexOf('/') + 1).toLowerCase() }));
      if (res.stopped) message = 'This folder is very big, so some files are missing here';
    }
    if (!typing) drawQuick();
  }
  input.addEventListener('input', drawQuick);
  // Clicking somewhere else closes it, but switching to another window and back doesn't.
  input.addEventListener('blur', () => { if (document.hasFocus()) hideQuick(false); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by && shown.length) { chosen = (chosen + by + shown.length) % shown.length; mark(); }
    else if (e.key === 'Enter') pick(chosen);
    else if (e.key === 'Escape') hideQuick();
    else return;
    e.preventDefault();
  });

  // ---------- the search box: text in all files ----------
  const searchInput = document.getElementById('search-input');
  const results = document.getElementById('search-results');
  let searchTurn = 0;
  let timer = null;
  let first = null; // opens the first result

  function matchText(into, text, query) {
    const el = add(into, 'span', 'found-text');
    const sameCase = query !== query.toLowerCase(); // like rg: a capital letter makes capitals matter
    let at = sameCase ? text.indexOf(query) : text.toLowerCase().indexOf(query.toLowerCase());
    if (at === -1) { el.textContent = text.trim(); return; }
    // Start a little before the match, so it's visible in a narrow panel.
    const from = at > 24 ? at - 12 : text.length - text.trimStart().length;
    el.append(`${at > 24 ? '…' : ''}${text.slice(Math.min(from, at), at)}`);
    add(el, 'mark', '', text.slice(at, at + query.length));
    el.append(text.slice(at + query.length));
  }

  // The list of TODOs, in the same place as the search results.
  let todos = false;
  const todoButton = document.getElementById('search-todo');
  async function showTodos(on = true) {
    todos = on;
    todoButton.classList.toggle('on', on);
    if (!on) { search(); return; }
    if (!root()) return;
    const mine = ++searchTurn;
    const res = await window.bajen.findTodos(root());
    if (mine !== searchTurn) return;
    results.innerHTML = '';
    if (res.error) { add(results, 'div', 'quick-note', res.error); return; }
    const total = res.found.reduce((n, f) => n + f.hits.length, 0);
    add(results, 'div', 'quick-note', total ? `${total}${res.stopped ? '+' : ''} left for later, in ${res.found.length} ${res.found.length === 1 ? 'file' : 'files'}` : 'Nothing left for later. BAJEN looks for TODO, FIXME, HACK, XXX and BUG in comments, and empty [ ] boxes');
    for (const f of res.found) {
      const head = add(results, 'div', 'node found-file');
      fileParts(head, f.file);
      head.title = f.file;
      head.addEventListener('click', () => openFile(`${root()}/${f.file}`));
      for (const h of f.hits) {
        const row = add(results, 'div', 'node found-line');
        add(row, 'span', `todo-kind${h.kind === 'TODO' || h.kind === '[ ]' ? '' : ' strong'}`, h.kind);
        add(row, 'span', 'found-text', h.text || 'no words');
        row.title = `Line ${h.line}`;
        row.addEventListener('click', () => openFile(`${root()}/${f.file}`, { line: h.line, col: 1 }));
      }
    }
  }
  todoButton.addEventListener('click', () => showTodos(!todos));

  async function search() {
    todos = false;
    todoButton.classList.remove('on');
    clearTimeout(timer);
    const query = searchInput.value;
    const mine = ++searchTurn;
    first = null;
    if (!query || !root()) { results.innerHTML = ''; return; }
    if (query.trim().length < 2) { results.innerHTML = ''; add(results, 'div', 'quick-note', 'Type at least 2 letters'); return; }
    const folder = root();
    const slow = setTimeout(() => { if (mine === searchTurn) { results.innerHTML = ''; add(results, 'div', 'quick-note', 'Searching…'); } }, 300);
    const res = await window.bajen.findText(folder, query);
    clearTimeout(slow);
    if (mine !== searchTurn) return;
    results.innerHTML = '';
    results.scrollTop = 0;
    if (res.error) { add(results, 'div', 'quick-note', res.error); return; }
    const total = res.found.reduce((n, f) => n + f.hits.length, 0);
    const early = res.stopped === 'limit' ? ' (there are more: type a longer text)' : res.stopped === 'time' ? ' (stopped: this folder is very big)' : '';
    add(results, 'div', 'quick-note', total ? `${total} ${total === 1 ? 'line' : 'lines'} in ${res.found.length} ${res.found.length === 1 ? 'file' : 'files'}${early}` : `Nothing found${early}`);
    for (const { file, hits } of res.found) {
      const go = (hit) => openFile(`${folder}/${file}`, hit);
      if (!first) first = () => go(hits[0]);
      const head = add(results, 'div', 'node found-file');
      fileParts(head, file);
      replaceButton(head, 'Replace in this file', { file });
      add(head, 'span', 'right', String(hits.length));
      head.title = file;
      head.addEventListener('click', () => go(hits[0]));
      for (const hit of hits) {
        const row = add(results, 'div', 'node found-line');
        add(row, 'span', 'found-number', String(hit.line));
        matchText(row, hit.text, query);
        replaceButton(row, 'Replace on this line', { file, line: hit.line });
        row.title = `Line ${hit.line}: ${hit.text.trim().slice(0, 300)}`;
        row.addEventListener('click', () => {
          for (const o of results.querySelectorAll('.selected')) o.classList.remove('selected');
          row.classList.add('selected');
          go(hit);
        });
      }
    }
  }
  // ---------- replace: every place, one file or one line ----------
  const replaceInput = document.getElementById('replace-input');
  const said = document.getElementById('replace-said');
  const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  let replacing = false;
  async function replace(where = {}) {
    const query = searchInput.value;
    if (replacing || !root()) return;
    if (query.trim().length < 2) { toast('Search for something first'); return; }
    replacing = true;
    try {
      const folder = root();
      await settle(); // BAJEN IDE saves by itself, so do that first
      const what = { query, by: replaceInput.value, ...where };
      const plan = await window.bajen.replaceText(folder, { ...what, dry: true });
      if (plan.error) { toast(plan.error); return; }
      if (!plan.count) { toast("Nothing to replace: it isn't there any more"); search(); return; }
      const waiting = unsaved().filter((p) => plan.files.includes(p));
      if (waiting.length) { toast(`Save ${waiting.map((p) => p.split('/').pop()).join(', ')} first`); return; }
      if (!where.file) {
        const answer = await ask(what.by ? `Replace "${query}" with "${what.by}"?` : `Remove "${query}"?`,
          `${times(plan.count, 'place', 'places')} in ${times(plan.files.length, 'file', 'files')}. You can undo it right after.`, [what.by ? 'Replace all' : 'Remove all', 'Cancel']);
        if (answer !== 0) return;
      }
      const res = await window.bajen.replaceText(folder, what);
      if (res.error) { toast(res.error); return; }
      reload();
      said.innerHTML = '';
      add(said, 'span', '', `Replaced ${times(res.count, 'place', 'places')} in ${times(res.files.length, 'file', 'files')}${res.skipped.length ? `, ${times(res.skipped.length, 'file', 'files')} couldn't be changed` : ''}`);
      add(said, 'button', '', 'Undo').addEventListener('click', async () => {
        const back = await window.bajen.undoReplace();
        reload();
        said.innerHTML = '';
        toast(back.skipped.length ? `Put back ${times(back.files.length, 'file', 'files')}; ${back.skipped.length} had changed again` : 'Put back');
        search();
      });
      search();
    } finally { replacing = false; }
  }
  document.getElementById('replace-all').addEventListener('click', () => replace());
  replaceInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); replace(); }
    else if (e.key === 'Escape') searchInput.focus();
  });
  function replaceButton(into, label, where) {
    const b = add(into, 'button', 'row-button', '\ueb3d');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', (e) => { e.stopPropagation(); replace(where); });
  }

  function clear() {
    said.innerHTML = '';
    searchInput.value = '';
    search();
  }
  searchInput.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, searchInput.value ? 250 : 0); });
  searchInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && first) first();
    else if (e.key === 'Escape') { if (searchInput.value) clear(); else searchInput.blur(); }
  });

  return { choose, showTodos,
    quickOpen,
    clear,
    again: () => { if (searchInput.value) search(); },
    focusSearch() { searchInput.focus(); searchInput.select(); },
  };
};
