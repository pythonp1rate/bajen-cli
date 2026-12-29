// BAJEN: the Git view in the side panel, in the spirit of GitLens. It shows what you've changed, the commits,
// the branches and the stashes of one project. Click a file to see its changes. At the top you commit, push and pull;
// + and − on a file pick it for the next commit or take it out again.

window.startGitView = function ({ iconFor, showDiff, onChanged, folders, ask, beforeCommit, toast }) {
  const view = document.getElementById('git-view');
  const badge = document.getElementById('git-count');
  const title = document.getElementById('git-project');
  let repo = null;
  let picking = false;       // the list of projects is showing
  let shown = '';            // what's on screen, to redraw only when something changed
  let count = 50;            // how many commits to list
  let visible = false;
  let turn = 0;              // newer requests win over older, slower ones
  const open = new Set(['changes', 'commits', 'branches']); // opened sections, commits and branches
  const loaded = new Map();  // what opened commits and branches contain
  let picked = null;         // the row you clicked last

  const LETTERS = { M: 'changed', A: 'new', D: 'deleted', R: 'renamed', C: 'copied', T: 'changed type', U: "new, git doesn't follow it yet", '!': 'conflict' };
  const letterClass = (l) => (l === 'A' || l === 'U' ? 'added' : l === 'D' || l === '!' ? 'removed' : 'changed');

  // How long ago, kept short: "5 min", "3 h", "2 d", "4 w", "6 mo", "1 y". Point at a commit for the full date.
  function ago(time) {
    const s = Math.max(0, Date.now() / 1000 - time);
    const steps = [[31536000, 'y'], [2592000, 'mo'], [604800, 'w'], [86400, 'd'], [3600, 'h'], [60, 'min']];
    for (const [size, name] of steps) {
      const n = Math.floor(s / size);
      if (n >= 1) return `${n} ${name}`;
    }
    return 'now';
  }

  // One row. All text goes in as plain text, never as HTML.
  function row(into, { key, depth = 0, icon, tint, file, text, extra, right, rightClass, tip, fold, cls = '', click, acts = [] }) {
    const el = document.createElement('div');
    el.className = `node ${cls}${fold && open.has(key) ? ' open' : ''}${key && key === picked ? ' selected' : ''}`;
    el.style.paddingLeft = `${4 + depth * 14}px`;
    const add = (name, value) => {
      const span = document.createElement('span');
      span.className = name;
      span.textContent = value;
      el.appendChild(span);
      return span;
    };
    add('chev', fold ? '\u203a' : '');
    if (file) iconFor(add('ficon', ''), file);
    if (icon) add('ficon', icon).style.color = tint || 'var(--text-dim)';
    add('fname', text);
    add('extra', extra || '');
    for (const [glyph, label, run] of acts) {
      const b = document.createElement('button');
      b.className = 'row-button';
      b.textContent = glyph;
      b.title = label;
      b.setAttribute('aria-label', `${label}: ${text}`);
      b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
      el.appendChild(b);
    }
    if (right) add(`right ${rightClass || ''}`, right);
    if (tip) el.title = tip;
    if (click) {
      el.addEventListener('click', () => {
        for (const o of view.querySelectorAll('.selected')) o.classList.remove('selected');
        el.classList.add('selected');
        picked = key;
        click();
      });
    }
    into.appendChild(el);
    return el;
  }
  const note = (into, text, depth = 1) => row(into, { depth, text, cls: 'note' });

  function toggle(key) {
    if (!open.delete(key)) open.add(key);
    draw();
  }

  function section(key, name, number, fill) {
    row(view, { key, text: name, right: number ? String(number) : '', rightClass: 'count', fold: true, cls: 'section', click: () => toggle(key) });
    if (open.has(key)) fill();
  }

  function fileRow(f, depth, key, source, acts) {
    const name = f.file.split('/').pop();
    const dir = f.file.includes('/') ? f.file.slice(0, f.file.lastIndexOf('/')) : '';
    row(view, {
      key, depth, file: name, acts, text: name, extra: dir, right: f.letter, rightClass: letterClass(f.letter),
      tip: `${f.from ? `${f.from} → ` : ''}${f.file} (${LETTERS[f.letter] || f.letter})`,
      click: () => showDiff({ repo, ...source, file: f.file, from: f.from, untracked: f.untracked, letter: f.letter }),
    });
  }

  // Opened commits and branches fetch what's inside them the first time.
  function inside(key, fetch, depth, fill) {
    const have = loaded.get(key);
    if (have && have.list) { fill(have.list); return; }
    if (have) { note(view, have.error || 'Loading…', depth); return; }
    loaded.set(key, {});
    note(view, 'Loading…', depth);
    const from = repo;
    fetch().then((res) => {
      if (from !== repo) return;
      loaded.set(key, res);
      draw();
    });
  }

  function commitRow(c, depth, where) {
    const key = `${where}:${c.hash}`;
    const refs = c.refs ? c.refs.split(', ').map((r) => r.replace('HEAD -> ', '')).filter((r) => !/(^|\/)HEAD$/.test(r)).join(', ') : '';
    row(view, {
      key, depth, icon: '\ueafc', tint: c.unpushed ? 'var(--accent)' : 'var(--t-blue)', text: c.subject, right: ago(c.time), fold: true,
      extra: c.unpushed ? '↑' : '',
      tip: `${c.subject}${c.body ? `\n\n${c.body}` : ''}\n\n${c.author ? `${c.author}, ` : ''}${new Date(c.time * 1000).toLocaleString()}\n${c.hash.slice(0, 7)}${refs ? ` · ${refs}` : ''}${c.unpushed ? '\n↑ Not pushed yet' : ''}`,
      click: () => toggle(key),
    });
    if (!open.has(key)) return;
    if (c.author) note(view, `${c.author} · ${c.hash.slice(0, 7)}`, depth + 1);
    inside(`files:${c.hash}`, () => window.bajen.gitFiles(repo, c.hash), depth + 1, (list) => {
      if (!list.length) note(view, 'No files changed', depth + 1);
      for (const f of list.slice(0, 500)) fileRow(f, depth + 1, `${key}:${f.file}`, { hash: c.hash });
    });
  }

  function branchRow(b) {
    const key = `branch:${b.ref}`;
    const track = b.track === 'gone' ? 'gone online' : (b.track || '').replace(/ahead /, '↑').replace(/behind /, '↓').replace(', ', ' ');
    row(view, {
      key, depth: 1, icon: b.current ? '\uf00c' : b.remote ? '\uf0c2' : '\ue0a0', tint: b.current ? 'var(--accent)' : 'var(--text-dim)',
      text: b.name, extra: track, right: ago(b.time), fold: true, cls: b.current ? 'current' : '',
      tip: `${b.name}${b.current ? '\nThe branch you\'re on' : ''}${b.upstream ? `\nOnline: ${b.upstream}` : b.remote ? '\nA branch online (as of your last fetch)' : '\nOnly on this computer'}${/↑/.test(track) ? '\n↑ commits not pushed yet' : ''}${/↓/.test(track) ? '\n↓ commits to pull' : ''}`,
      click: () => toggle(key),
    });
    if (open.has(key)) inside(key, () => window.bajen.gitLog(repo, b.ref, 30), 2, (list) => { for (const c of list) commitRow(c, 2, key); });
  }

  // ---------- commit, push and pull ----------
  const PLUS = '\uea60', MINUS = '\ueb3b';
  const commitBox = document.getElementById('git-commit');
  const message = document.getElementById('git-message');
  const commitButton = document.getElementById('git-commit-button');
  const syncButton = document.getElementById('git-sync');
  const said = document.getElementById('git-said');
  const drafts = new Map(); // a half-written message per project
  let working = '';         // what git is doing right now
  let syncHow = '';

  function drawCommit() {
    commitBox.classList.toggle('show', !!data && !picking);
    if (!data) return;
    const { status, commits, remotes } = data;
    const conflicts = status.changed.some((f) => f.letter === '!');
    const n = status.staged.length || status.changed.length;
    message.placeholder = 'Message (Ctrl+Enter)';
    commitButton.textContent = working === 'commit' ? 'Committing\u2026' : conflicts ? 'Solve the conflicts first'
      : !n ? 'Nothing to commit' : status.staged.length ? `Commit ${n} picked ${n === 1 ? 'file' : 'files'}` : `Commit all (${n})`;
    commitButton.title = `Commit on ${status.branch} (Ctrl+Enter)`;
    commitButton.disabled = !!working || conflicts || !n;
    const onBranch = status.branch && status.branch !== '(detached)';
    syncHow = !onBranch || !remotes.length ? '' : !status.upstream ? (commits.length ? 'publish' : '') : status.behind ? 'pull' : status.ahead ? 'push' : '';
    const labels = { publish: 'Publish this branch', pull: `Pull \u2193${status.behind}`, push: `Push \u2191${status.ahead}` };
    syncButton.textContent = ['push', 'pull', 'publish'].includes(working) ? 'Talking to the server\u2026' : labels[syncHow] || '';
    syncButton.style.display = syncButton.textContent ? '' : 'none';
    syncButton.disabled = !!working;
  }
  // Runs one thing at a time, and shows what git says if it doesn't work.
  async function work(name, run) {
    if (working || !repo) return false;
    working = name;
    said.textContent = '';
    drawCommit();
    const from = repo;
    let res;
    try { res = await run(from); } catch (err) { res = { error: err.message }; } finally { working = ''; }
    if (from === repo) {
      if (res.error) said.textContent = res.error;
      shown = '';
      await refresh();
    }
    drawCommit();
    return !res.error;
  }
  async function stage(names, on, conflict) {
    if (conflict && await ask('Is the conflict solved?', `Picking ${names[0]} tells git that you're done with it.`, ["Yes, it's solved", 'Cancel']) !== 0) return;
    await work('stage', (r) => window.bajen.gitStage(r, names, on));
  }
  async function commit() {
    if (!data || commitButton.disabled) return;
    const text = message.value.trim();
    if (!text) { toast('Write a message first'); message.focus(); return; }
    const mine = repo;
    if (!await beforeCommit(mine) || mine !== repo) return;
    const all = !data.status.staged.length;
    if (await work('commit', (r) => window.bajen.gitCommit(r, text, all))) {
      drafts.delete(mine);
      if (mine === repo) message.value = '';
      toast('Committed');
    }
  }
  async function sync(how) {
    const done = { push: 'Pushed', publish: 'Published', pull: 'Pulled' };
    if (await work(how, (r) => window.bajen.gitSync(r, how))) toast(done[how]);
  }
  commitButton.addEventListener('click', commit);
  syncButton.addEventListener('click', () => syncHow && sync(syncHow));
  message.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); commit(); }
  });

  let data = null;
  function draw() {
    drawCommit();
    if (picking || !data) return;
    const scroll = view.scrollTop;
    view.innerHTML = '';
    const { status, commits, branches, stashes } = data;
    row(view, {
      icon: '\ue0a0', tint: 'var(--accent)', text: status.branch === '(detached)' ? 'not on a branch' : status.branch, cls: 'on-branch',
      extra: [status.ahead ? `↑${status.ahead} to push` : '', status.behind ? `↓${status.behind} to pull` : ''].filter(Boolean).join('  '),
    });
    section('changes', 'CHANGES', status.staged.length + status.changed.length, () => {
      if (!status.staged.length && !status.changed.length) note(view, 'Nothing changed since the last commit');
      const names = (list) => list.flatMap((f) => (f.from ? [f.from, f.file] : [f.file]));
      const heading = (text, acts) => row(view, { depth: 1, text, cls: 'note', acts });
      const whole = status.changed.filter((f) => f.letter !== '!');
      if (status.staged.length) heading('Ready to commit (staged)', [[MINUS, 'Take all out', () => stage(names(status.staged), false)]]);
      for (const f of status.staged.slice(0, 500)) fileRow(f, 1, `staged:${f.file}`, { staged: true }, [[MINUS, 'Take out of the next commit', () => stage(names([f]), false)]]);
      if (status.changed.length) heading('Not staged', whole.length ? [[PLUS, 'Pick all', () => stage(names(whole), true)]] : []);
      for (const f of status.changed.slice(0, 500)) fileRow(f, 1, `changed:${f.file}`, {}, [[PLUS, 'Pick for the next commit', () => stage(names([f]), true, f.letter === '!')]]);
      if (Math.max(status.staged.length, status.changed.length) > 500) note(view, 'Only the first 500 files are shown');
    });
    section('commits', 'COMMITS', 0, () => {
      if (!commits.length) note(view, 'No commits yet');
      for (const c of commits) commitRow(c, 1, 'commit');
      if (commits.length >= count) row(view, { depth: 1, text: 'Show more…', cls: 'more', click: () => { count += 100; refresh(); } });
    });
    const local = branches.filter((b) => !b.remote), remote = branches.filter((b) => b.remote);
    section('branches', 'BRANCHES', local.length, () => {
      if (!local.length) note(view, 'No branches yet');
      local.forEach(branchRow);
    });
    if (remote.length) section('remotes', 'BRANCHES ONLINE', remote.length, () => remote.forEach(branchRow));
    if (stashes.length) section('stashes', 'STASHES', stashes.length, () => { for (const s of stashes) commitRow({ ...s, author: '', body: '', refs: '' }, 1, 'stash'); });
    view.scrollTop = scroll;
  }

  // The list of projects: when no project is open, or when you click the project's name.
  async function pick() {
    picking = true;
    drawCommit();
    const mine = ++turn;
    const list = await window.bajen.gitProjects([repo && repo.slice(0, repo.lastIndexOf('/')), ...await folders()]);
    if (mine !== turn) return;
    view.innerHTML = '';
    view.scrollTop = 0;
    title.textContent = 'pick a project';
    title.title = '';
    if (!list.length) note(view, 'No git projects found here', 0);
    for (const p of list) {
      row(view, { key: p.path, icon: '\uf07b', tint: 'var(--t-brightBlue)', text: p.name, right: p.path === repo ? 'open' : ago(p.used / 1000), tip: p.path, click: () => use(p.path) });
    }
  }

  function use(path) {
    picking = false;
    if (path !== repo) {
      if (repo) drafts.set(repo, message.value);
      message.value = drafts.get(path) || '';
      said.textContent = '';
      repo = path;
      data = null;
      count = 50;
      loaded.clear();
      picked = null;
      for (const key of [...open]) if (key.includes(':')) open.delete(key);
      badge.textContent = '';
    }
    shown = '';
    title.textContent = repo.split('/').pop();
    title.title = `${repo}\nClick to pick another project`;
    drawCommit();
    if (!data) { view.innerHTML = ''; note(view, 'Loading…', 0); }
    return refresh();
  }

  async function refresh() {
    if (!repo || picking) return;
    const mine = ++turn;
    const res = await window.bajen.gitOverview(repo, count);
    if (mine !== turn || picking) return;
    if (res.error) {
      data = null;
      shown = '';
      drawCommit();
      view.innerHTML = '';
      note(view, `Git says: ${res.error}`, 0);
      return;
    }
    const now = JSON.stringify(res);
    if (now === shown) return;
    const first = !shown;
    shown = now;
    data = res;
    for (const key of [...loaded.keys()]) if (key.startsWith('branch:')) loaded.delete(key); // may have new commits
    const n = res.status.staged.length + res.status.changed.length;
    badge.textContent = n ? String(n) : '';
    draw();
    if (!first) onChanged();
  }

  // Show the project this file or folder is in, if it's in one.
  async function follow(path) {
    if (!path) return false;
    const found = await window.bajen.gitFind(path);
    if (!found) return false;
    if (found !== repo || picking) await use(found);
    return true;
  }

  title.addEventListener('click', () => { if (!picking) pick(); else if (repo) use(repo); });
  document.getElementById('git-refresh').addEventListener('click', () => {
    if (picking) { pick(); return; }
    loaded.clear();
    if (data && data.remotes.length) work('fetch', (r) => window.bajen.gitSync(r, 'fetch')); // also asks what's new online
    else { shown = ''; refresh(); }
  });

  // Keep up with changes made anywhere (the editor, the terminal, another program) while the view is showing.
  let busy = false;
  setInterval(async () => {
    if (!visible || busy || document.hidden || !view.offsetParent) return;
    busy = true;
    try { await refresh(); } finally { busy = false; }
  }, 4000);

  return {
    follow,
    refresh,
    write: () => message.focus(),
    next: () => (syncHow ? { name: syncButton.textContent, run: () => sync(syncHow) } : null),
    async show(candidates) {
      visible = true;
      if (repo && !picking) { await refresh(); return; }
      for (const path of candidates) if (await follow(path)) return;
      await pick();
    },
    hide() { visible = false; },
  };
};

// Turns git's text about one file into a page: line numbers, + and - in front, and coloured lines.
window.renderDiff = function (into, text) {
  into.innerHTML = '';
  const say = (words) => {
    const el = document.createElement('div');
    el.className = 'diff-note';
    el.textContent = words;
    into.appendChild(el);
  };
  if (!text.trim()) { say('No changes to show here any more.'); return; }
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const table = document.createElement('div');
  table.className = 'diff-lines';
  let before = 0, after = 0, inPart = false, drawn = 0;
  const add = (kind, a, b, sign, words) => {
    const el = document.createElement('div');
    el.className = `dl ${kind}`;
    for (const [name, value] of [['num', a], ['num', b], ['sign', sign], ['code', words]]) {
      const span = document.createElement('span');
      span.className = name;
      span.textContent = value;
      el.appendChild(span);
    }
    table.appendChild(el);
    drawn++;
  };
  for (const line of lines) {
    if (drawn >= 5000) break;
    const part = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/);
    if (part) {
      before = Number(part[1]);
      after = Number(part[2]);
      inPart = true;
      add('part', '', '', '', `Line ${after || before}${part[3] ? `  ·  ${part[3]}` : ''}`);
    } else if (line.startsWith('diff --')) inPart = false;
    else if (!inPart) {
      if (/^Binary files/.test(line)) say("This isn't a text file, so its changes can't be shown.");
      else if (/^rename (from|to) /.test(line)) say(line.replace('rename from', 'Renamed from').replace('rename to', 'to'));
    } else if (line[0] === '+') add('added', '', after++, '+', line.slice(1));
    else if (line[0] === '-') add('removed', before++, '', '−', line.slice(1));
    else if (line[0] === '\\') add('part', '', '', '', 'No empty line at the end of the file');
    else add('same', before++, after++, '', line.slice(1));
  }
  into.appendChild(table);
  if (drawn >= 5000) say('This is a very long change: only the first 5000 lines are shown.');
  if (!drawn && !into.querySelector('.diff-note')) say('The file is empty, or only its settings changed.');
};
