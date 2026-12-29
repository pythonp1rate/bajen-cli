// BAJEN: the test panel for Python in BAJEN IDE. Runs pytest (tests.js) and shows which tests pass.
// Nothing runs until you press a button: finding the tests also means running the top of your test files.

window.startTests = function ({ iconFor, root, file, openFile, saveAll, debugTest, toast }) {
  const view = document.getElementById('tests-view');
  const summary = document.getElementById('tests-summary');
  const badge = document.getElementById('tests-count');
  const GLYPH = { passed: '\ueba4', failed: '\uea87', skipped: '\ueabd', running: '\ueb19', '': '\ueabc' };
  const WORDS = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped', running: 'Running', '': 'Not run yet' };
  let project = null;        // { dir, python }
  let forRoot = null;
  let tests = new Map();     // id -> { id, file, names, line, state, time, why, text, at }
  let broken = [];           // test files pytest couldn't read
  let note = '';
  let job = null;            // { id, collect } while pytest is running
  let number = 0;
  const folded = new Set();
  const opened = new Set();  // failed tests whose whole message shows

  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text || '';
    into.appendChild(el);
    return el;
  }
  const all = () => [...tests.values()];
  const count = (state) => all().filter((t) => t.state === state).length;
  // What pytest needs to run just this one. Its own names are counted from another folder in some projects.
  const target = (t) => [t.file, ...t.names].join('::');

  async function start(which, collect = false) {
    if (job) { toast('The tests are already running'); return; }
    if (!root()) return;
    const mine = { id: `tests-${Date.now()}-${++number}`, collect };
    job = mine;
    const failed = await saveAll();
    if (failed) { job = null; toast(`Couldn't save ${failed}`); return; }
    if (!project || forRoot !== root()) { tests = new Map(); broken = []; }
    if (!project || forRoot !== root() || !which) project = await window.bajen.testsFind(root(), file());
    forRoot = root();
    note = '';
    mine.fresh = !which; // everything: tests that are gone disappear from the list
    if (!which) broken = [];
    for (const t of which || all()) if (!collect) t.state = '';
    window.bajen.testsRun(mine.id, { ...project, collect, args: which ? which.map(target) : [] });
    draw();
  }
  const runAll = () => start(null);
  function runFile(path = file()) {
    const list = all().filter((t) => t.file === path);
    if (list.length) start(list);
    else if (path && /\.py$/.test(path)) start([{ file: path, names: [] }]);
    else toast('Open a Python test file first');
  }

  window.bajen.onTests((id, m) => {
    if (!job || job.id !== id) return;
    if (m.kind === 'tests') {
      const old = tests;
      if (job.fresh) tests = new Map();
      for (const t of m.tests) tests.set(t.id, { state: '', ...(old.get(t.id) || {}), ...t });
    } else if (m.kind === 'broken') broken.push(m);
    else if (m.kind === 'start') { const t = tests.get(m.id); if (t) Object.assign(t, { state: 'running', why: '', text: '', at: null }); }
    else if (m.kind === 'result') {
      const t = tests.get(m.id);
      // A test that passed can still fail while it cleans up, but not the other way around.
      if (t && (t.state !== 'failed' || m.result === 'failed')) Object.assign(t, { state: m.result, time: m.time, why: m.why || '', text: m.text || '', at: m.at || null });
    } else if (m.kind === 'end') {
      for (const t of all()) if (t.state === 'running') t.state = '';
      if (/No module named pytest/.test(m.said)) note = `pytest isn't installed for this project. In the terminal, in ${project.dir.split('/').pop()}:\n\nuv pip install pytest`;
      else if (![0, 1, 2, 5].includes(m.code) && !job.stopped) note = `pytest couldn't run:\n\n${m.said.trim().slice(-1500)}`;
      else if (!tests.size && !broken.length) note = 'No tests found. pytest looks for files called test_something.py.';
      job = null;
    }
    drawSoon();
  });

  let timer = null;
  function drawSoon() { if (!timer) timer = setTimeout(() => { timer = null; draw(); }, 80); }

  function button(into, glyph, title, run) {
    const b = add(into, 'button', 'row-button', glyph);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
    return b;
  }
  function fileHead(path, list) {
    const shown = path.startsWith(`${root()}/`) ? path.slice(root().length + 1) : path;
    const cut = shown.lastIndexOf('/');
    const name = shown.slice(cut + 1);
    const el = add(view, 'div', `node test-file${folded.has(path) ? '' : ' open'}`);
    add(el, 'span', 'chev', '\u203a');
    iconFor(add(el, 'span', 'ficon'), name);
    add(el, 'span', 'fname', name);
    add(el, 'span', 'extra', cut > 0 ? shown.slice(0, cut) : '');
    if (list.length) button(el, '\uead3', `Run the tests in ${name}`, () => start(list));
    el.title = shown;
    el.addEventListener('click', () => { if (!folded.delete(path)) folded.add(path); draw(); });
  }
  function testRow(t) {
    const name = t.names.join(' \u203a ');
    const el = add(view, 'div', `node test ${t.state || 'new'}`);
    add(el, 'span', 'ficon', GLYPH[t.state]);
    add(el, 'span', 'fname', name);
    button(el, '\uead8', `Debug ${name}`, async () => { const failed = await saveAll(); if (failed) toast(`Couldn't save ${failed}`); else debugTest({ ...project, target: target(t), name: t.names[t.names.length - 1], file: t.file }); });
    button(el, '\uead3', `Run ${name}`, () => start([t]));
    el.title = `${name}\n${WORDS[t.state]}${t.time > 0.05 ? ` in ${t.time.toFixed(1)} s` : ''}`;
    el.addEventListener('click', () => openFile(t.file, { line: t.line, col: 1 }));
    if (t.state !== 'failed') return;
    const why = add(view, 'div', 'test-why');
    const long = opened.has(t.id);
    add(why, 'pre', '', long ? t.text : (t.why || t.text).split('\n').slice(0, 4).join('\n'));
    const links = add(why, 'div', 'test-links');
    const link = (words, run) => add(links, 'button', '', words).addEventListener('click', run);
    if (t.at && t.at.file.startsWith('/')) link(`Go to line ${t.at.line}`, () => openFile(t.at.file, { line: t.at.line, col: 1 }));
    link(long ? 'Show less' : 'Show everything', () => { if (!opened.delete(t.id)) opened.add(t.id); draw(); });
  }

  function draw() {
    const [passed, failed, skipped] = [count('passed'), count('failed') + broken.length, count('skipped')];
    badge.textContent = failed ? String(failed) : '';
    if (forRoot && forRoot !== root() && !job) { project = null; tests = new Map(); broken = []; note = ''; }
    summary.textContent = job ? (job.collect ? 'Looking\u2026' : `${passed + failed + skipped} of ${tests.size || '\u2026'}`)
      : [failed && `${failed} failed`, passed && `${passed} passed`, skipped && `${skipped} skipped`].filter(Boolean).join(', ');
    summary.title = summary.textContent;
    if (!view.offsetParent) return;
    const scroll = view.scrollTop;
    view.innerHTML = '';
    const top = add(view, 'div', 'tests-top');
    if (job) {
      const { id } = job;
      add(top, 'button', 'wide-button quiet', job.stopped ? 'Stopping\u2026' : 'Stop').addEventListener('click', () => { if (job && job.id === id) { job.stopped = true; window.bajen.testsStop(id); draw(); } });
    } else {
      add(top, 'button', 'wide-button', 'Run all tests').addEventListener('click', runAll);
      const failedTests = all().filter((t) => t.state === 'failed');
      if (failedTests.length) add(top, 'button', 'wide-button quiet', `Run the failed ${failedTests.length === 1 ? 'one' : failedTests.length} again`).addEventListener('click', () => start(failedTests));
      if (!tests.size) {
        const b = add(top, 'button', 'wide-button quiet', 'Only find them');
        b.title = 'Lists the tests without running them';
        b.addEventListener('click', () => start(null, true));
      }
    }
    if (note) add(view, 'pre', 'tests-note', note);
    for (const b of broken) {
      const el = add(view, 'div', 'node test failed');
      add(el, 'span', 'ficon', GLYPH.failed);
      add(el, 'span', 'fname', b.file || 'Test files');
      el.title = "pytest couldn't read this file";
      if (b.file && project) el.addEventListener('click', () => openFile(b.file.startsWith('/') ? b.file : `${project.dir}/${b.file}`));
      add(add(view, 'div', 'test-why'), 'pre', '', b.text.split('\n').slice(-8).join('\n'));
    }
    const files = new Map();
    for (const t of all()) files.set(t.file, [...(files.get(t.file) || []), t]);
    for (const [path, list] of files) {
      fileHead(path, list);
      if (!folded.has(path)) list.forEach(testRow);
    }
    view.scrollTop = scroll;
  }
  return { draw, runAll, runFile, stop: () => { if (job) window.bajen.testsStop(job.id); } };
};
