// BAJEN: reads git projects for the Git view in the side panel.
// It only looks. Nothing here stages, commits, switches branch, fetches or pushes.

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
  const status = { branch: '', upstream: '', ahead: 0, behind: 0, staged: [], changed: [] };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14);
    else if (line.startsWith('# branch.upstream ')) status.upstream = line.slice(18);
    else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { status.ahead = Number(m[1]); status.behind = Number(m[2]); }
    } else if (line.startsWith('? ')) status.changed.push({ file: line.slice(2), letter: 'U', untracked: true });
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
  const [commits, unpushed, refs, stashes] = await Promise.all([
    log(repo, 'HEAD', count).catch(() => []), // a new project without commits
    status.upstream ? git(repo, ['rev-list', '--max-count=500', '@{upstream}..HEAD', '--']).catch(none) : '',
    git(repo, ['for-each-ref', '--sort=-committerdate', '--count=300',
      '--format=%(refname)%1f%(refname:short)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(committerdate:unix)%1f%(symref)',
      'refs/heads', 'refs/remotes']).catch(none),
    git(repo, ['stash', 'list', '-z', `--format=%H${SEP}%at${SEP}%gs`]).catch(none),
  ]);
  const ahead = new Set(unpushed.split('\n'));
  for (const c of commits) c.unpushed = ahead.has(c.hash);
  const branches = refs.split('\n').filter(Boolean).map((line) => {
    const [ref, name, head, upstream, track, time, symref] = line.split(SEP);
    return { ref, name, current: head === '*', upstream, track, time: Number(time), symref, remote: ref.startsWith('refs/remotes/') };
  }).filter((b) => !b.symref);
  return {
    repo, status, commits, branches,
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

module.exports = { find, projects, overview, log, files, diff };
