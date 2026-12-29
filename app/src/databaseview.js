// BAJEN: the Database view in the side panel (your databases and their tables), and the page that shows rows and runs SQL.
// database.js does the talking.

window.startDatabase = function ({ root, openPage, ask, toast }) {
  const NULL = '\u0001null';
  const view = document.getElementById('database-view');
  let list = null;
  let visible = false;
  let turn = 0;
  const open = new Map();  // database id -> its tables, 'loading' or { error }
  const wide = new Set();  // tables that show their columns
  const pages = new Map(); // path of a tab -> { id, sql, run }
  let number = 0;

  function add(into, tag, cls, text) { const el = document.createElement(tag); el.className = cls; el.textContent = text || ''; into.appendChild(el); return el; }
  const quote = (name) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
  function mini(into, glyph, title, run) { const b = add(into, 'button', 'row-button', glyph); b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); run(); }); }

  async function refresh() {
    const mine = ++turn;
    list = null;
    open.clear();
    draw();
    const res = await window.bajen.dbList(root());
    if (mine !== turn) return;
    list = res.list || [];
    draw(res.error);
  }
  async function toggle(id) {
    if (open.has(id)) { open.delete(id); draw(); return; }
    open.set(id, 'loading');
    draw();
    const res = await window.bajen.dbTables(id);
    if (!open.has(id)) return;
    open.set(id, res.error ? { error: res.error } : res.tables);
    draw();
  }
  function draw(error) {
    if (!visible) return;
    const scroll = view.scrollTop;
    view.innerHTML = '';
    if (error) add(view, 'div', 'quick-note', error);
    if (!list) add(view, 'div', 'quick-note', 'Looking\u2026');
    else if (!list.length) add(view, 'div', 'quick-note', 'No Postgres databases found. BAJEN looks in the .env files of this folder, in running Docker containers and on this computer.');
    for (const c of list || []) {
      const has = open.get(c.id);
      const head = add(view, 'div', `node db-head${has ? ' open' : ''}`);
      add(head, 'span', 'chev', '\u203a');
      add(head, 'span', 'ficon', '\uf1c0');
      add(head, 'span', 'fname', c.name);
      add(head, 'span', 'extra', c.about);
      if (c.added) mini(head, '\uea76', 'Take it off the list', async () => { await window.bajen.dbForget(c.id); refresh(); });
      mini(head, '\uea7f', 'Write SQL', () => page(c, ''));
      head.title = c.about;
      head.addEventListener('click', () => toggle(c.id));
      if (has === 'loading') add(view, 'div', 'quick-note', 'Connecting\u2026');
      else if (has && has.error) add(view, 'div', 'quick-note db-error', has.error);
      else if (has) {
        if (!has.length) add(view, 'div', 'quick-note', 'No tables here yet');
        for (const t of has) {
          const key = `${c.id}/${t.schema}.${t.name}`;
          const row = add(view, 'div', `node db-table${wide.has(key) ? ' open' : ''}`);
          const chev = add(row, 'span', 'chev', '\u203a');
          chev.title = 'Show the columns';
          chev.addEventListener('click', (e) => { e.stopPropagation(); if (!wide.delete(key)) wide.add(key); draw(); });
          add(row, 'span', 'ficon', t.view ? '\uea70' : '\uebb7');
          add(row, 'span', 'fname', t.schema === 'public' ? t.name : `${t.schema}.${t.name}`);
          if (!t.view && t.rows) add(row, 'span', 'right', `~${Number(t.rows).toLocaleString('en')}`).title = 'About this many rows';
          row.addEventListener('click', () => page(c, `select * from ${t.schema === 'public' ? '' : `${quote(t.schema)}.`}${quote(t.name)} limit 200`, `${t.schema}.${t.name}`));
          if (wide.has(key)) for (const col of t.columns || []) {
            const line = add(view, 'div', 'node db-column');
            add(line, 'span', 'fname', col.name + (col.key ? ' (key)' : ''));
            add(line, 'span', 'extra', col.type);
          }
        }
      }
    }
    const box = add(view, 'div', 'db-add');
    const input = add(box, 'input', 'name-input');
    Object.assign(input, { placeholder: 'Add: postgresql://user@host/name', spellcheck: false, title: 'Press Enter to add it. A password is only remembered until you close BAJEN' });
    input.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter' || !input.value.trim()) return;
      const res = await window.bajen.dbAdd(input.value.trim());
      if (res.error) toast(res.error); else refresh();
    });
    view.scrollTop = scroll;
  }

  // Opens a tab with a box for SQL and the rows under it.
  function page(c, sql, name = '') {
    const path = `db:${c.id}/${name || `SQL ${++number}`}`;
    if (!pages.has(path)) pages.set(path, { c, sql, run: !!sql });
    openPage(path);
  }
  function fill(into, path) {
    const p = pages.get(path);
    if (!p) return;
    const top = add(into, 'div', 'db-top');
    const text = add(top, 'textarea', 'name-input');
    Object.assign(text, { value: p.sql, spellcheck: false, rows: Math.min(12, Math.max(2, p.sql.split('\n').length)), placeholder: 'Write SQL here and press Ctrl+Enter' });
    const bar = add(top, 'div', 'db-bar');
    const go = add(bar, 'button', 'wide-button', 'Run');
    go.title = 'Ctrl+Enter';
    const said = add(bar, 'span', 'db-said', `${p.c.name}, ${p.c.about}`);
    const rowsEl = add(into, 'div', 'db-rows');
    let running = false;
    async function run(write = false) {
      if (running) return;
      running = true;
      go.disabled = true;
      said.textContent = 'Running\u2026';
      const started = Date.now();
      const sql = text.selectionStart !== text.selectionEnd ? text.value.slice(text.selectionStart, text.selectionEnd) : text.value;
      const res = await window.bajen.dbQuery(p.c.id, sql, write);
      running = false;
      go.disabled = false;
      if (res.needsWrite) {
        said.textContent = 'Not run';
        const answer = await ask('This may change the database', `It will be run on ${p.c.name} (${p.c.about}), and can't be undone from here.`, ['Run it', 'Cancel']);
        if (answer === 0) run(true);
        return;
      }
      rowsEl.innerHTML = '';
      if (res.error) { said.textContent = 'It went wrong'; add(rowsEl, 'pre', 'tests-note db-error', res.error); return; }
      const { rows, more } = window.parseCsv(res.csv, ',', 2001);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (!rows.length) { said.textContent = `Done in ${seconds} s`; return; }
      said.textContent = `${more ? 'The first ' : ''}${rows.length - 1} ${rows.length === 2 ? 'row' : 'rows'} in ${seconds} s`;
      window.drawTable(rowsEl, { columns: rows[0], rows: rows.slice(1).map((r) => r.map((v) => (v === NULL ? null : v))) });
    }
    go.addEventListener('click', () => run());
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); e.stopPropagation(); run(); } });
    if (p.run) run(); else setTimeout(() => text.focus(), 0);
  }
  // Runs an SQL file you're writing: pick the database first if there are several.
  async function runText(sql, choose) {
    if (!list) { const res = await window.bajen.dbList(root()); list = res.list || []; }
    if (!list.length) { toast('No Postgres databases found. Look in the Database view'); return; }
    const start = (c) => page(c, sql);
    if (list.length === 1) start(list[0]);
    else choose({ hint: 'Run it on which database?', items: list.map((c) => ({ ...c, from: c.about })), pick: start });
  }
  return { show() { visible = true; if (!list) refresh(); else draw(); }, hide() { visible = false; }, refresh, fill, runText, forget: (path) => pages.delete(path), clear() { list = null; if (visible) refresh(); } };
};
