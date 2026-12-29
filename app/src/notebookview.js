// BAJEN: Jupyter notebooks (.ipynb) in BAJEN IDE. Cells you can write in and run, with their text, tables and pictures.
// Only the cell you're in has a real editor, so long notebooks stay quick. What others made in a notebook is cleaned
// before it shows, and none of it runs until you press a button.

window.createNotebook = function (into, file, { editor, look, root, toast, ask, theme }) {
  const TEXT_MOST = 100000;
  let nb = null;
  let stamp = null;
  let cells = [];          // { raw, el, state, model, html }
  let active = null;
  let monaco = null;
  let ed = null;
  let kernel = null;       // { id, ready, python }
  let queue = [];
  let busy = null;
  let saveTimer = null;
  let dirty = false;
  let conflict = false;
  let removed = null;      // the last cell you took away
  let closed = false;
  let number = 0;

  const add = (parent, tag, cls = '', text = '') => { const el = document.createElement(tag); el.className = cls; el.textContent = text; parent.appendChild(el); return el; };
  const join = (v) => (Array.isArray(v) ? v.join('') : v === undefined || v === null ? '' : String(v));
  const split = (text) => (text ? text.match(/[^\n]*\n|[^\n]+$/g) : []);
  const source = (c) => (c.model ? c.model.getValue() : join(c.raw.source));
  const button = (parent, glyph, title, run, cls = 'act') => { const b = add(parent, 'button', cls, glyph); b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); run(); }); return b; };

  into.classList.add('notebook');
  const bar = add(into, 'div', 'nb-bar');
  const list = add(into, 'div', 'nb-cells');
  list.tabIndex = 0;
  button(bar, 'Run all', 'Run every cell from the top', runAll, 'nb-button');
  const stopButton = button(bar, 'Stop', 'Stop the cell that is running', interrupt, 'nb-button');
  button(bar, 'Restart', 'Start Python again, with nothing in its memory', restart, 'nb-button');
  button(bar, 'Clear results', 'Take away all results from the file', () => { for (const c of cells) if (c.raw.cell_type === 'code') { c.raw.outputs = []; c.raw.execution_count = null; drawOutputs(c); } changed(); }, 'nb-button');
  const undoButton = button(bar, 'Put the cell back', 'Undo taking away a cell', () => { if (!removed) return; insert(removed.at, removed.raw); removed = null; undoButton.hidden = true; }, 'nb-button');
  undoButton.hidden = true;
  const about = add(bar, 'span', 'nb-about');

  function drawBar() {
    stopButton.disabled = !busy;
    about.textContent = busy ? (kernel && !kernel.ready ? 'Starting Python\u2026' : `Running${queue.length ? `, ${queue.length} waiting` : ''}\u2026`) : kernel && kernel.ready ? `Python: ${kernel.python}` : 'Python starts when you run a cell';
  }

  // ---------- saving: by itself, half a second after a change ----------
  function changed() { dirty = true; clearTimeout(saveTimer); if (!conflict) saveTimer = setTimeout(save, 500); }
  function text() {
    nb.cells = cells.map((c) => { c.raw.source = split(source(c)); return c.raw; });
    return `${JSON.stringify(nb, null, 1)}\n`;
  }
  let saving = Promise.resolve();
  function save(asked = false) {
    clearTimeout(saveTimer);
    if (!dirty || !nb || (conflict && !asked)) return saving;
    const data = text();
    dirty = false;
    saving = saving.then(async () => {
      let res = await window.bajen.writeFile(file, data, stamp);
      if (res.changed) {
        conflict = true;
        const answer = await ask(`${file.split('/').pop()} has changed on disk`, 'Something else has changed it since you opened it. Which one do you want to keep?', ['Mine', 'The one on disk']);
        conflict = false;
        if (answer === 1) { await load(); return; }
        res = await window.bajen.writeFile(file, data, null);
      }
      if (res.error) { dirty = true; toast(`Couldn't save ${file.split('/').pop()}: ${res.error}`); } else stamp = res.stamp;
    });
    return saving;
  }
  const flush = () => { save(); };
  window.addEventListener('beforeunload', flush);
  const watching = setInterval(async () => {
    if (!nb || dirty || busy || conflict || document.hidden || !into.offsetParent) return;
    const [now] = await window.bajen.folderStamps([file]);
    if (now !== null && now !== stamp && !dirty && !busy) load();
  }, 2000);

  // ---------- results ----------
  // Programs colour their text with codes. This turns them into the theme's colours.
  const COLOURS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
  function plain(parent, words) {
    // "\r" goes back to the start of the line, like progress bars do.
    let t = words.length > TEXT_MOST ? `\u2026\n${words.slice(-TEXT_MOST)}` : words;
    t = t.replace(/\r\n/g, '\n').split('\n').map((l) => { const p = l.replace(/\r+$/, ''); return p.slice(p.lastIndexOf('\r') + 1); }).join('\n');
    const pre = add(parent, 'pre', 'nb-text');
    let colour = '', bold = false;
    for (const part of t.split(/(\x1b\[[0-9;]*m)/)) {
      const m = part.match(/^\x1b\[([0-9;]*)m$/);
      if (!m) { if (part) { const s = add(pre, 'span', '', part.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')); if (colour) s.style.color = colour; if (bold) s.style.fontWeight = 700; } continue; }
      const codes = m[1].split(';').map(Number);
      for (let i = 0; i < codes.length; i++) {
        const n = codes[i];
        if (!n) { colour = ''; bold = false; } else if (n === 1) bold = true; else if (n === 22) bold = false; else if (n === 39) colour = '';
        else if (n >= 30 && n <= 37) colour = `var(--t-${COLOURS[n - 30]})`; else if (n >= 90 && n <= 97) colour = `var(--t-bright${COLOURS[n - 90][0].toUpperCase()}${COLOURS[n - 90].slice(1)})`;
        else if (n === 38 || n === 48) i += codes[i + 1] === 5 ? 2 : 4;
      }
    }
    return pre;
  }
  function rich(parent, data) {
    const picture = ['image/png', 'image/jpeg', 'image/gif'].find((t) => data[t]);
    if (picture) { add(parent, 'img', 'nb-image').src = `data:${picture};base64,${join(data[picture]).replace(/\s/g, '')}`; return; }
    if (data['image/svg+xml']) { add(parent, 'img', 'nb-image').src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(join(data['image/svg+xml']))}`; return; }
    if (data['text/html']) {
      const box = add(parent, 'div', 'nb-html markdown-body');
      box.innerHTML = window.DOMPurify.sanitize(join(data['text/html']), { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button'], FORBID_ATTR: ['id', 'class'] });
      if (box.textContent.trim() || box.querySelector('img')) return;
      box.remove(); // it only had code in it, like interactive charts do
    }
    if (data['text/markdown']) { const box = add(parent, 'div', 'markdown-body'); box.innerHTML = window.renderMarkdown(join(data['text/markdown']), file); return; }
    plain(parent, join(data['text/latex'] || data['text/plain']) || 'This kind of result can\'t show here');
  }
  function drawOutputs(c) {
    if (!c.outEl) return;
    c.outEl.innerHTML = '';
    for (const o of c.raw.outputs || []) {
      if (o.output_type === 'stream') plain(c.outEl, join(o.text)).classList.toggle('nb-error-text', o.name === 'stderr');
      else if (o.output_type === 'error') plain(add(c.outEl, 'div', 'nb-error'), (o.traceback || []).join('\n') || `${o.ename}: ${o.evalue}`);
      else rich(c.outEl, o.data || {});
    }
    mark(c);
  }
  function mark(c) {
    if (!c.count) return;
    c.count.textContent = c.state === 'busy' ? '\ueb19' : c.state === 'waiting' ? '\u2026' : c.raw.execution_count ? `[${c.raw.execution_count}]` : '[ ]';
    c.el.classList.toggle('is-busy', c.state === 'busy');
  }
  const later = new Set();
  function drawSoon(c) { if (!later.size) requestAnimationFrame(() => { for (const x of later) drawOutputs(x); later.clear(); }); later.add(c); }

  // ---------- cells ----------
  function drawText(c) {
    const words = source(c);
    if (c.raw.cell_type === 'markdown') {
      c.body.className = 'nb-body markdown-body';
      c.body.innerHTML = words.trim() ? window.renderMarkdown(words, file) : '<p class="nb-empty">Empty text. Double-click to write</p>';
      window.drawDiagrams(c.body, theme());
      return;
    }
    c.body.className = 'nb-body nb-source';
    c.body.textContent = words || ' ';
    const at = c.shown = {};
    if (c.raw.cell_type === 'code') monaco.editor.colorize(words, 'python', { tabSize: 4 }).then((html) => { if (c.shown === at && active !== c) c.body.innerHTML = html; }); // Monaco makes this html safe
  }
  function drawCell(c) {
    const el = c.el = document.createElement('section');
    el.className = `nb-cell nb-${c.raw.cell_type}`;
    const side = add(el, 'div', 'nb-side');
    const main = add(el, 'div', 'nb-main');
    if (c.raw.cell_type === 'code') {
      button(side, '\ueb2c', 'Run (Ctrl+Enter). Shift+Enter also goes to the next one', () => run([c]), 'nb-run');
      c.count = add(side, 'span', 'nb-count');
    } else c.count = null;
    const tools = add(main, 'div', 'nb-tools');
    button(tools, '\ueaa1', 'Move up', () => move(c, -1), 'row-button');
    button(tools, '\uea9a', 'Move down', () => move(c, 1), 'row-button');
    button(tools, c.raw.cell_type === 'code' ? '\ueb1d' : '\ueac4', c.raw.cell_type === 'code' ? 'Make it text' : 'Make it code', () => change(c), 'row-button');
    button(tools, '\uea81', 'Take away', () => take(c), 'row-button');
    c.body = add(main, 'div', 'nb-body');
    c.outEl = add(main, 'div', 'nb-out');
    const more = add(el, 'div', 'nb-add');
    button(more, '+ Code', 'New code under this', () => { insert(cells.indexOf(c) + 1, fresh('code'), true); }, '');
    button(more, '+ Text', 'New text under this', () => { insert(cells.indexOf(c) + 1, fresh('markdown'), true); }, '');
    c.body.addEventListener(c.raw.cell_type === 'markdown' ? 'dblclick' : 'mousedown', (e) => {
      if (active === c || e.button) return;
      e.preventDefault();
      const place = document.caretRangeFromPoint(e.clientX, e.clientY);
      edit(c, c.raw.cell_type === 'code' ? place : null);
    });
    drawText(c);
    drawOutputs(c);
    return el;
  }
  const fresh = (kind) => ({ cell_type: kind, ...(kind === 'code' ? { execution_count: null } : {}), ...(nb.nbformat > 4 || nb.nbformat_minor >= 5 ? { id: Math.random().toString(16).slice(2, 10) } : {}), metadata: {}, ...(kind === 'code' ? { outputs: [] } : {}), source: [] });
  function insert(at, raw, write) {
    const c = { raw, state: '' };
    cells.splice(at, 0, c);
    list.insertBefore(drawCell(c), at + 1 < cells.length ? cells[at + 1].el : list.lastElementChild);
    changed();
    if (write) edit(c);
    return c;
  }
  function take(c) {
    leave();
    const at = cells.indexOf(c);
    c.raw.source = split(source(c));
    removed = { at, raw: c.raw };
    undoButton.hidden = false;
    cells.splice(at, 1);
    queue = queue.filter((q) => q !== c);
    c.el.remove();
    if (c.model) c.model.dispose();
    c.model = null;
    changed();
  }
  function move(c, by) {
    const at = cells.indexOf(c);
    if (at + by < 0 || at + by >= cells.length) return;
    leave();
    cells.splice(at, 1);
    cells.splice(at + by, 0, c);
    list.insertBefore(c.el, at + by + 1 < cells.length ? cells[at + by + 1].el : list.lastElementChild);
    changed();
  }
  function change(c) {
    leave();
    const at = cells.indexOf(c);
    const raw = { ...fresh(c.raw.cell_type === 'code' ? 'markdown' : 'code'), source: split(source(c)) };
    if (c.model) c.model.dispose();
    cells.splice(at, 1);
    c.el.remove();
    insert(at, raw);
  }

  // Puts the editor in a cell.
  function edit(c, place) {
    if (closed) return;
    // Where you clicked, counted in letters.
    let letters = null;
    if (place && c.body.contains(place.startContainer)) { const r = document.createRange(); r.selectNodeContents(c.body); r.setEnd(place.startContainer, place.startOffset); const f = document.createElement('div'); f.appendChild(r.cloneContents()); for (const br of f.querySelectorAll('br')) br.replaceWith('\n'); letters = f.textContent.length; }
    leave();
    active = c;
    c.el.classList.add('is-active');
    if (!c.model) {
      c.model = monaco.editor.createModel(source(c), c.raw.cell_type === 'code' ? 'python' : 'markdown', monaco.Uri.from({ scheme: 'bajen-cell', path: `${file}/${++number}` }));
      c.model.updateOptions({ tabSize: 4, insertSpaces: true });
      c.model.onDidChangeContent(changed);
    }
    c.body.className = 'nb-body nb-editing';
    c.body.textContent = '';
    const box = add(c.body, 'div', 'code-editor');
    ed = monaco.editor.create(box, { ...look(), model: c.model, theme: 'bajen', automaticLayout: true, fixedOverflowWidgets: true, minimap: { enabled: false }, lineNumbers: 'off', glyphMargin: false, folding: false, lineDecorationsWidth: 4, scrollBeyondLastLine: false, overviewRulerLanes: 0,
      wordWrap: c.raw.cell_type === 'code' ? 'off' : 'on', renderLineHighlight: 'none', stickyScroll: { enabled: false }, scrollbar: { vertical: 'hidden', alwaysConsumeMouseWheel: false, horizontalScrollbarSize: 8 }, padding: { top: 6, bottom: 6 } });
    const mine = ed;
    const fit = () => { box.style.height = `${mine.getContentHeight()}px`; };
    ed.onDidContentSizeChange(fit);
    fit();
    ed.layout();
    const K = monaco.KeyCode, M = monaco.KeyMod;
    ed.addAction({ id: 'nb.run', label: 'Run the cell', keybindings: [M.CtrlCmd | K.Enter], run: () => run([c]) });
    ed.addAction({ id: 'nb.runNext', label: 'Run the cell and go to the next', keybindings: [M.Shift | K.Enter], run: () => { run([c]); const next = cells[cells.indexOf(c) + 1]; if (next) { if (next.raw.cell_type === 'code') edit(next); else { leave(); list.focus(); next.el.scrollIntoView({ block: 'nearest' }); } } else insert(cells.length, fresh('code'), true); } });
    ed.addAction({ id: 'nb.save', label: 'Save', keybindings: [M.CtrlCmd | K.KeyS], run: () => save(true) });
    ed.addAction({ id: 'nb.leave', label: 'Stop writing', keybindings: [K.Escape], precondition: '!suggestWidgetVisible && !findWidgetVisible', run: () => { leave(); list.focus(); } });
    if (letters !== null) ed.setPosition(c.model.getPositionAt(letters));
    ed.focus();
    c.el.scrollIntoView({ block: 'nearest' });
  }
  function leave() {
    if (!active) return;
    const c = active;
    active = null;
    if (ed) ed.dispose();
    ed = null;
    c.el.classList.remove('is-active');
    drawText(c);
  }

  // ---------- running ----------
  async function wake() {
    if (kernel) return kernel;
    const mine = kernel = { id: `nb-${Date.now()}-${++number}`, ready: false, python: '' };
    drawBar();
    const res = await window.bajen.notebookStart(mine.id, file, root());
    if (res.error) { if (kernel === mine) kernel = null; stopped(res.error); return null; }
    if (closed || kernel !== mine) { window.bajen.notebookStop(mine.id); return null; }
    mine.python = res.python;
    return mine;
  }
  function stopped(error) {
    const c = busy;
    if (c && error) { c.raw.outputs = [{ output_type: 'stream', name: 'stderr', text: split(error) }]; }
    busy = null;
    if (c) { c.state = ''; drawOutputs(c); }
    for (const q of queue) { q.state = ''; mark(q); }
    queue = [];
    drawBar();
  }
  function run(which) {
    for (const c of which) {
      if (c.raw.cell_type === 'markdown') { if (active === c) { leave(); list.focus(); } continue; }
      if (c.raw.cell_type !== 'code' || c === busy || queue.includes(c)) continue;
      c.state = 'waiting';
      mark(c);
      queue.push(c);
    }
    next();
  }
  function runAll() { leave(); run(cells.filter((c) => c.raw.cell_type === 'code' && source(c).trim())); }
  async function next() {
    if (busy || !queue.length) { drawBar(); return; }
    const c = busy = queue.shift();
    c.state = 'busy';
    c.raw.outputs = [];
    c.raw.execution_count = null;
    c.clear = false;
    drawOutputs(c);
    drawBar();
    const k = await wake();
    if (!k || busy !== c) return;
    if (k.ready) go();
  }
  function go() { if (busy && kernel) { drawBar(); window.bajen.notebookSend(kernel.id, { kind: 'run', cell: ++number, code: source(busy) }); busy.number = number; } }
  function interrupt() {
    for (const q of queue) { q.state = ''; mark(q); }
    queue = [];
    if (kernel && kernel.ready && busy) window.bajen.notebookSend(kernel.id, { kind: 'interrupt' });
    drawBar();
  }
  function restart() {
    if (!kernel) { toast('Python starts when you run a cell'); return; }
    window.bajen.notebookStop(kernel.id);
    kernel = null;
    stopped();
    toast('Python starts again with the next cell you run');
  }
  const questions = new Map();
  function receive(m) {
    if (m.kind === 'ready') { kernel.ready = true; go(); drawBar(); return; }
    if (m.kind === 'suggestions') { const done = questions.get(m.number); if (done) done(m); return; }
    if (['died', 'failed', 'ended'].includes(m.kind)) {
      const said = m.text || (m.said || '').trim().split('\n').slice(-3).join('\n');
      kernel = null;
      stopped(m.kind === 'died' ? 'Python stopped by itself. It may have run out of memory.' : `Python couldn't start:\n${said}`);
      return;
    }
    const c = busy;
    if (!c || m.cell !== c.number) return;
    if (m.kind === 'done') {
      const failed = (c.raw.outputs || []).some((o) => o.output_type === 'error');
      c.state = '';
      busy = null;
      drawOutputs(c);
      if (failed) { for (const q of queue) { q.state = ''; mark(q); } queue = []; } // like Jupyter: the rest wait for you
      changed();
      next();
      return;
    }
    const outs = c.raw.outputs;
    const { content, type } = m;
    if (type === 'execute_input') { c.raw.execution_count = content.execution_count; return; }
    if (type === 'clear_output') { if (content.wait) c.clear = true; else c.raw.outputs = []; drawSoon(c); return; }
    if (type === 'update_display_data') {
      const id = (content.transient || {}).display_id;
      for (const other of cells) for (const o of other.raw.outputs || []) if (id && other.shows && other.shows.get(o) === id) { o.data = content.data; drawSoon(other); }
      return;
    }
    if (c.clear) { outs.length = 0; c.clear = false; }
    if (type === 'stream') {
      const last = outs[outs.length - 1];
      if (last && last.output_type === 'stream' && last.name === content.name) last.text = split((join(last.text) + content.text).slice(-2e6)); // a runaway loop can't fill the memory
      else outs.push({ name: content.name, output_type: 'stream', text: split(content.text) });
    } else if (type === 'error') outs.push({ ename: content.ename, evalue: content.evalue, output_type: 'error', traceback: content.traceback });
    else {
      const o = { data: Object.fromEntries(Object.entries(content.data).map(([k, v]) => [k, typeof v === 'string' && !/^image\/(png|jpe?g|gif)$/.test(k) ? split(v) : v])), ...(type === 'execute_result' ? { execution_count: content.execution_count } : {}), metadata: content.metadata || {}, output_type: type };
      outs.push(o);
      if ((content.transient || {}).display_id) { c.shows = c.shows || new Map(); c.shows.set(o, content.transient.display_id); }
    }
    drawSoon(c);
  }
  // Suggestions come from the running Python, so it knows your variables.
  function complete(model, position) {
    if (!kernel || !kernel.ready || busy || !cells.some((c) => c.model === model)) return Promise.resolve([]);
    const n = ++number;
    const code = model.getValue();
    const at = model.getOffsetAt(position);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { questions.delete(n); resolve([]); }, 3000);
      questions.set(n, (m) => {
        clearTimeout(timer);
        questions.delete(n);
        // Python counts letters, Monaco counts halves of the rare long ones (emoji).
        const turn = (k) => model.getPositionAt([...code].slice(0, k).join('').length);
        const range = monaco.Range.fromPositions(turn(m.start), turn(m.end));
        resolve(m.matches.map((t) => ({ label: t, insertText: t, kind: monaco.languages.CompletionItemKind.Variable, range })));
      });
      window.bajen.notebookSend(kernel.id, { kind: 'complete', number: n, code, at: [...code.slice(0, at)].length });
    });
  }

  async function load() {
    const res = await window.bajen.readFile(file);
    if (closed) return;
    leave();
    for (const c of cells) if (c.model) c.model.dispose();
    cells = [];
    list.innerHTML = '';
    let error = res.error;
    if (!error) {
      try { nb = res.text.trim() ? JSON.parse(res.text) : { cells: [], metadata: {}, nbformat: 4, nbformat_minor: 5 }; if (!Array.isArray(nb.cells)) throw new Error('it was made with a very old Jupyter'); } catch (err) { nb = null; error = `This notebook can't be read: ${err.message}`; }
    }
    if (error) { add(list, 'div', 'quick-note', error); return; }
    stamp = res.stamp;
    dirty = false;
    cells = nb.cells.filter((c) => c && ['code', 'markdown', 'raw'].includes(c.cell_type)).map((raw) => ({ raw, state: '' }));
    for (const c of cells) list.appendChild(drawCell(c));
    const end = add(list, 'div', 'nb-end');
    button(end, '+ Code', 'New code at the end', () => insert(cells.length, fresh('code'), true), 'nb-button');
    button(end, '+ Text', 'New text at the end', () => insert(cells.length, fresh('markdown'), true), 'nb-button');
    drawBar();
  }
  drawBar();
  editor.monaco().then((m) => { monaco = m; return load(); }).catch((err) => add(list, 'div', 'quick-note', err.message));

  return {
    receive, complete, flush: () => save(), recolour() { if (monaco && nb) for (const c of cells) if (c !== active && c.raw.cell_type !== 'raw') drawText(c); },
    owns: (id) => !!kernel && kernel.id === id,
    moved(to) { file = to; },
    async close() {
      leave();
      const last = save();
      closed = true;
      clearInterval(watching);
      window.removeEventListener('beforeunload', flush);
      if (kernel) window.bajen.notebookStop(kernel.id);
      await last;
      for (const c of cells) if (c.model) c.model.dispose();
    },
  };
};
