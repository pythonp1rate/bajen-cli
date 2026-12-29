// BAJEN: reads git projects for the Git view in the side panel.
// Most of it only looks. What changes a project is at the end (stage, commit, push, pull), and only runs when you ask.

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const SEP = '\x1f'; // between the parts of one line
const HASH = /^[0-9a-f]{40,64}$/;

function git(repo, args, okCodes = [0]) {
  // fsmonitor off: a project's own settings can't make this start other programs.
  const always = ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-c', 'color.ui=false', '-c', 'log.showSignature=false'];
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C.UTF-8' };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name];
  return new Promise((resolve, reject) => {
    execFile('git', [...always, ...args], { cwd: repo, env, timeout: 15000, maxBuffer: 32 * 1024 * 1024 }, (err, out, errText) => {
      if (err && !okCodes.includes(err.code)) reject(new Error(err.code === 'ENOENT' ? "git isn't installed" : (errText || err.message).trim().split('\n')[0]));
      else resolve(out);
    });
  });
}

const isRepo = (folder) => fs.existsSync(path.join(folder, '.git'));

// The git project a file or folder is in, or null.
function find(start) {
  let dir = start;
  while (dir) {
    if (isRepo(dir)) return dir;
    if (dir === path.dirname(dir)) return null;
    dir = path.dirname(dir);
  }
  return null;
}

// Git projects directly inside these folders, the ones used last first.
function projects(folders) {
  const found = new Map();
  for (const folder of new Set(folders.filter(Boolean))) {
    let entries = [];
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(folder, e.name);
      if (!e.isDirectory() || found.has(full) || !isRepo(full)) continue;
      let used = 0;
      for (const f of ['.git/index', '.git/HEAD', '.git/logs/HEAD']) {
        try { used = Math.max(used, fs.statSync(path.join(full, f)).mtimeMs); } catch { /* not there */ }
      }
      found.set(full, { path: full, name: e.name, used });
    }
  }
  return [...found.values()].sort((a, b) => b.used - a.used).slice(0, 200);
}

function parseStatus(out) {
  const status = { branch: '', upstream: '', ahead: 0, behind: 0, staged: [], changed: [], ignored: [] };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14);
    else if (line.startsWith('# branch.upstream ')) status.upstream = line.slice(18);
    else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { status.ahead = Number(m[1]); status.behind = Number(m[2]); }
    } else if (line.startsWith('? ')) status.changed.push({ file: line.slice(2), letter: 'U', untracked: true });
    else if (line.startsWith('! ')) status.ignored.push(line.slice(2));
    else if (line.startsWith('u ')) status.changed.push({ file: line.split(' ').slice(10).join(' '), letter: '!' });
    else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const words = line.split(' ');
      const renamed = words[0] === '2';
      const file = words.slice(renamed ? 9 : 8).join(' ');
      const from = renamed ? parts[++i] : undefined;
      const [x, y] = words[1];
      if (x !== '.') status.staged.push({ file, from, letter: x });
      if (y !== '.') status.changed.push({ file, from: y === 'R' ? from : undefined, letter: y });
    }
  }
  return status;
}

// For the explorer: what's changed and what's ignored in the projects these folders belong to, with full paths.
// A new folder counts as one item, and so does an ignored one (node_modules, for example).
async function marks(folders) {
  const repos = [...new Set(folders.map(find).filter(Boolean))].slice(0, 8);
  const all = await Promise.all(repos.map(async (repo) => {
    try {
      const { staged, changed, ignored, ahead, behind } = parseStatus(await git(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal', '--ignored=matching']));
      const full = (file) => path.join(repo, file).replace(/\/$/, '');
      const letters = {};
      for (const { file, letter } of [...staged, ...changed]) letters[full(file)] = letter; // changed wins over staged
      // Changed online but not pulled yet, as of the last fetch.
      const incoming = {};
      if (behind) {
        const out = await git(repo, ['diff', '--no-ext-diff', '--name-status', '-M', '-z', 'HEAD...@{upstream}', '--']).catch(() => '');
        const parts = out.split('\0').filter(Boolean);
        for (let i = 0; i < parts.length;) {
          const letter = parts[i++][0];
          incoming[full(parts[i++])] = letter; // for a renamed file: the name it still has here
          if (letter === 'R' || letter === 'C') i++;
        }
      }
      const waiting = new Set(changed.map((c) => c.file));
      const onlyStaged = staged.filter((s) => !waiting.has(s.file)).map((s) => full(s.file));
      return { repo, letters, staged: onlyStaged, incoming, ignored: ignored.map(full), ahead, behind };
    } catch { return null; }
  }));
  return all.filter(Boolean);
}

async function log(repo, ref, count) {
  if (ref !== 'HEAD' && !/^refs\/(heads|remotes)\//.test(ref)) throw new Error('Unknown branch');
  const out = await git(repo, ['log', '-z', `--max-count=${Number(count) || 50}`, `--format=%H${SEP}%an${SEP}%at${SEP}%D${SEP}%s${SEP}%b`, ref, '--']);
  return out.split('\0').filter(Boolean).map((line) => {
    const [hash, author, time, refs, subject, body] = line.split(SEP);
    return { hash, author, time: Number(time), refs, subject, body: (body || '').trim().slice(0, 1000) };
  });
}

// Everything the Git view shows at first: changes, commits, branches and stashes.
async function overview(repo, count) {
  const none = () => '';
  const status = parseStatus(await git(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']));
  const [commits, unpushed, refs, stashes, remotes] = await Promise.all([
    log(repo, 'HEAD', count).catch(() => []), // a new project without commits
    status.upstream ? git(repo, ['rev-list', '--max-count=500', '@{upstream}..HEAD', '--']).catch(none) : '',
    git(repo, ['for-each-ref', '--sort=-committerdate', '--count=300',
      '--format=%(refname)%1f%(refname:short)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(committerdate:unix)%1f%(symref)',
      'refs/heads', 'refs/remotes']).catch(none),
    git(repo, ['stash', 'list', '-z', `--format=%H${SEP}%at${SEP}%gs`]).catch(none),
    git(repo, ['remote']).catch(none),
  ]);
  const ahead = new Set(unpushed.split('\n'));
  for (const c of commits) c.unpushed = ahead.has(c.hash);
  const branches = refs.split('\n').filter(Boolean).map((line) => {
    const [ref, name, head, upstream, track, time, symref] = line.split(SEP);
    return { ref, name, current: head === '*', upstream, track, time: Number(time), symref, remote: ref.startsWith('refs/remotes/') };
  }).filter((b) => !b.symref);
  return {
    repo, status, commits, branches, remotes: remotes.split('\n').filter(Boolean),
    stashes: stashes.split('\0').filter(Boolean).map((line) => {
      const [hash, time, subject] = line.split(SEP);
      return { hash, time: Number(time), subject };
    }),
  };
}

// The files one commit (or stash) changed.
async function files(repo, hash) {
  if (!HASH.test(hash)) throw new Error('Unknown commit');
  const out = await git(repo, ['show', '--format=', '--diff-merges=first-parent', '--no-ext-diff', '-M', '--name-status', '-z', hash, '--']);
  const parts = out.split('\0').filter(Boolean);
  const list = [];
  for (let i = 0; i < parts.length;) {
    const letter = parts[i++].trim()[0];
    const from = letter === 'R' || letter === 'C' ? parts[i++] : undefined;
    list.push({ letter, from, file: parts[i++] });
  }
  return list;
}

// What changed in one file: in a commit, or since the last one.
async function diff(repo, { hash, staged, untracked, file, from }) {
  const how = ['--no-ext-diff', '--no-textconv', '--no-color', '-M', '-U4'];
  const names = [file, from].filter(Boolean);
  if (hash) {
    if (!HASH.test(hash)) throw new Error('Unknown commit');
    return git(repo, ['show', '--format=', '--diff-merges=first-parent', ...how, hash, '--', ...names]);
  }
  // A new file git doesn't know yet: compare it with nothing (git then answers 1 for "different").
  if (untracked) return git(repo, ['diff', '--no-index', ...how, '--', '/dev/null', file], [0, 1]);
  return git(repo, ['diff', ...(staged ? ['--cached'] : []), ...how, '--', ...names]);
}

// The file as git knows it (staged, or in the last commit), to mark changed lines in the editor. null: git doesn't have it.
async function base(file) {
  const repo = find(path.dirname(file));
  if (!repo) return null;
  return git(repo, ['show', `:0:${path.relative(repo, file)}`]).catch(() => null);
}

// Both versions of a file with changes, to show them side by side: { before, after }. null: too big, or not text.
async function sides(repo, { hash, staged, untracked, file, from, letter }) {
  if (hash && !HASH.test(hash)) throw new Error('Unknown commit');
  const at = (ref, name) => git(repo, ['show', `${ref}:${name}`]).catch(() => ''); // it isn't there: a new or a deleted file
  const old = from || file;
  const full = path.join(repo, file);
  if (path.relative(repo, full).startsWith('..')) throw new Error('Unknown file');
  const onDisk = () => { try { return fs.lstatSync(full).size > 5e6 ? null : fs.readFileSync(full, 'utf8'); } catch { return ''; } };
  const [before, after] = await Promise.all([
    untracked || letter === 'A' && !hash && staged ? '' : at(hash ? `${hash}^` : staged ? 'HEAD' : ':0', old),
    hash ? at(hash, file) : staged ? at(':0', file) : onDisk(),
  ]);
  if (after === null || [before, after].some((t) => t.length > 5e6 || t.slice(0, 8000).includes('\0'))) return null;
  return { before, after };
}

// Who last changed one line. "text" is what's in the editor right now, saved or not.
function blame(file, line, text) {
  const repo = find(path.dirname(file));
  if (!repo) return Promise.resolve({});
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C.UTF-8' };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name];
  const n = Math.max(1, Number(line) || 1);
  return new Promise((resolve) => {
    const child = execFile('git', ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', 'blame', '--porcelain', '-L', `${n},${n}`, '--contents', '-', '--', path.relative(repo, file)], { cwd: repo, env, timeout: 10000 }, async (err, out) => {
      if (err) { resolve({}); return; }
      const get = (name) => (out.match(new RegExp(`^${name} (.*)$`, 'm')) || [])[1] || '';
      const me = await git(repo, ['config', 'user.name']).catch(() => '');
      resolve({ hash: out.slice(0, 40), author: get('author'), you: !!me.trim() && get('author') === me.trim(), time: Number(get('author-time')), summary: get('summary') });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(text);
  });
}

// ---------- what changes a project ----------

// Like git() above, but it may take longer (your hooks, the network), and git's whole answer comes along if it says no.
function change(repo, args, extra = {}) {
  const env = { ...process.env, ...extra, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C.UTF-8' };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name];
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['--no-pager', '--literal-pathspecs', '-c', 'color.ui=false', ...args], { cwd: repo, env, timeout: 180000, maxBuffer: 32 * 1024 * 1024 }, (err, out, errText) => {
      if (!err) { resolve(true); return; }
      const said = `${errText}\n${out}`.trim();
      reject(new Error(err.code === 'ENOENT' ? "git isn't installed" : err.killed ? 'It took over 3 minutes, so it was stopped.' : (said || err.message).slice(-1500)));
    });
    child.stdin.end();
  });
}

// Pick files for the next commit, or take them out of it again. The files themselves don't change.
async function stage(repo, names, on) {
  if (!Array.isArray(names) || !names.length) return false;
  for (let i = 0; i < names.length; i += 500) await change(repo, [...(on ? ['add', '-A'] : ['reset', '-q']), '--', ...names.slice(i, i + 500)]);
  return true;
}

// "all" picks every change first, for when you haven't picked any yourself.
async function commit(repo, message, all) {
  if (!String(message).trim()) throw new Error('Write a message first.');
  if (all) await change(repo, ['add', '-A']);
  return change(repo, ['commit', '-q', '-m', String(message)]);
}

async function sync(repo, how) {
  if (how === 'fetch') return change(repo, ['fetch', '-q']);
  if (how === 'pull') return change(repo, ['pull', '-q', '--no-edit']);
  if (how === 'push') return change(repo, ['push', '-q']);
  if (how !== 'publish') throw new Error('Unknown action');
  const { branch } = parseStatus(await git(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=no']));
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  if (!branch || branch === '(detached)' || !remotes.length) throw new Error("This branch can't be published from here.");
  return change(repo, ['push', '-q', '-u', remotes.includes('origin') ? 'origin' : remotes[0], branch]);
}

// Fetching by itself must never ask you anything: no password box, no question in the terminal BAJEN was started from.
async function autoFetch(repo) {
  if (!isRepo(repo) || !(await git(repo, ['remote'])).trim()) return false;
  const ssh = (await git(repo, ['config', 'core.sshCommand']).catch(() => '')).trim() || process.env.GIT_SSH_COMMAND || 'ssh';
  return change(repo, ['-c', 'credential.interactive=false', 'fetch', '-q'], { GIT_SSH_COMMAND: `${ssh} -oBatchMode=yes`, GIT_ASKPASS: 'true', SSH_ASKPASS: 'true' });
}

module.exports = { autoFetch, sides, find, projects, marks, overview, log, files, diff, base, blame, stage, commit, sync };
