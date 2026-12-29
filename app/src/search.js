// BAJEN: finds files and text for Ctrl+P and the search box in the explorer. It uses ripgrep (rg), which skips
// what .gitignore leaves out. Only replace() and undo() at the end write anything.

const { spawn } = require('child_process');
const readline = require('readline');
const os = require('os');
const fs = require('fs');
const path = require('path');

const running = new Map(); // one search at a time per window and kind: a new one stops the old one

// Runs rg in a folder and collects its lines, until there are too many or it takes too long.
function rg(key, root, args, { limit, time }) {
  if (running.has(key)) running.get(key)();
  // Hidden files count too (.gitignore, .github …), but not in your home folder: that's mostly caches.
  const hidden = root === os.homedir() ? [] : ['--hidden'];
  const always = ['--no-config', '--color=never', '--no-messages', '--no-require-git', ...hidden,
    ...['.git', 'node_modules', '.venv', '__pycache__'].flatMap((name) => ['--glob', `!${name}`])];
  return new Promise((resolve, reject) => {
    const child = spawn('rg', [...always, ...args], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = [];
    let stopped = null; // why it ended early: 'limit', 'time' or 'replaced'
    const stop = (why) => { if (!stopped) { stopped = why; child.kill(); } };
    const replace = () => stop('replaced');
    running.set(key, replace);
    const timer = setTimeout(() => stop('time'), time);
    const done = () => {
      clearTimeout(timer);
      if (running.get(key) === replace) running.delete(key);
    };
    child.on('error', (err) => {
      done();
      reject(new Error(err.code === 'ENOENT' ? "ripgrep (rg) isn't installed" : err.message));
    });
    const reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', (line) => {
      if (stopped) return;
      lines.push(line);
      if (lines.length >= limit) stop('limit');
    });
    reader.on('close', () => { done(); resolve({ lines, stopped }); });
  });
}

const clean = (file) => file.replace(/^\.\//, '');

// Every file in the folder, as paths inside it.
async function files(key, root) {
  const { lines, stopped } = await rg(`files:${key}`, root, ['--files'], { limit: 250000, time: 8000 });
  return { files: lines.map(clean).sort(), stopped };
}

// Every line that contains the text. Capital letters only matter if you type one.
async function text(key, root, query) {
  const args = ['--null', '--no-heading', '--line-number', '--column', '--smart-case', '--fixed-strings',
    '--max-count=50', '--max-columns=400', '--max-columns-preview', '--max-filesize=2M', '-e', query, '--', './'];
  const { lines, stopped } = await rg(`text:${key}`, root, args, { limit: 1000, time: 10000 });
  const found = new Map(); // file -> its lines
  for (const line of lines) {
    const m = line.match(/^([^\0]+)\0(\d+):(\d+):(.*)$/);
    if (!m) continue;
    const file = clean(m[1]);
    if (!found.has(file)) found.set(file, []);
    found.get(file).push({ line: Number(m[2]), col: Number(m[3]), text: m[4] });
  }
  return {
    found: [...found].map(([file, hits]) => ({ file, hits })).sort((a, b) => a.file.localeCompare(b.file)),
    stopped,
  };
}

// Everything you've left for later: TODO, FIXME and so on, in comments.
async function todos(key, root) {
  const args = ['--null', '--no-heading', '--line-number', '--column', '--max-count=100', '--max-columns=400', '--max-columns-preview', '--max-filesize=2M', '--glob', '!*.lock', '--glob', '!package-lock.json',
    '-e', '(#|//|/\\*|\\*|<!--|--|;|"|%)\\s*(TODO|FIXME|HACK|XXX|BUG)\\b', '-e', '^\\s*[-*] \\[ \\]', '--', './'];
  const { lines, stopped } = await rg(`todos:${key}`, root, args, { limit: 2000, time: 10000 });
  const found = new Map();
  for (const line of lines) {
    const m = line.match(/^([^\0]+)\0(\d+):(\d+):(.*)$/);
    if (!m) continue;
    const file = clean(m[1]);
    const what = m[4].match(/\b(TODO|FIXME|HACK|XXX|BUG)\b[:\s]*(.*)/) || [0, '[ ]', m[4].replace(/^\s*[-*] \[ \]\s*/, '')];
    if (!found.has(file)) found.set(file, []);
    found.get(file).push({ line: Number(m[2]), kind: what[1], text: what[2].replace(/\s*(\*\/|-->)\s*$/, '') });
  }
  return { found: [...found].map(([file, hits]) => ({ file, hits })).sort((a, b) => a.file.localeCompare(b.file)), stopped };
}

const undos = new Map(); // window -> what the last replace changed

// Replaces text in the files that text() finds it in: all of them, one file, or one line of a file.
// "dry" changes nothing and only counts. Files that aren't plain UTF-8 text are left alone.
async function replace(key, root, { query, by, file, line, dry }) {
  if (typeof query !== 'string' || query.trim().length < 2) throw new Error('Type at least 2 letters');
  let names = [file];
  if (!file) {
    const { lines, stopped } = await rg(`replace:${key}`, root, ['--files-with-matches', '--smart-case', '--fixed-strings', '--max-filesize=2M', '-e', query, '--', './'], { limit: 5000, time: 20000 });
    if (stopped) throw new Error('Too many files to replace in at once. Type a longer text, or open a smaller folder.');
    names = lines.map(clean);
  }
  // The same rule as the search: a capital letter makes capitals matter.
  const find = new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), query === query.toLowerCase() ? 'giu' : 'gu');
  const changed = [];
  const skipped = [];
  let count = 0;
  for (const name of names) {
    const full = path.join(root, name);
    try {
      const before = fs.readFileSync(full);
      const text = before.toString('utf8');
      if (!Buffer.from(text).equals(before) || before.includes(0)) { skipped.push(name); continue; }
      let here = 0;
      const swap = (part) => part.replace(find, () => { here++; return by; });
      const after = Buffer.from(line ? text.split('\n').map((l, i) => (i === line - 1 ? swap(l) : l)).join('\n') : swap(text));
      if (!here) continue;
      if (!dry) fs.writeFileSync(full, after);
      count += here;
      changed.push({ full, before, after });
    } catch { skipped.push(name); }
  }
  if (!dry && changed.length) undos.set(key, changed);
  return { count, files: changed.map((c) => c.full), skipped };
}

// Puts back what the last replace changed, except in files that have changed again since.
function undo(key) {
  const files = [];
  const skipped = [];
  for (const { full, before, after } of undos.get(key) || []) {
    try {
      if (!fs.readFileSync(full).equals(after)) { skipped.push(full); continue; }
      fs.writeFileSync(full, before);
      files.push(full);
    } catch { skipped.push(full); }
  }
  undos.delete(key);
  return { files, skipped };
}

module.exports = { todos, files, text, replace, undo };
