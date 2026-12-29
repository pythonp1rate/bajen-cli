// BAJEN: finds and runs Python tests with pytest, for the test panel in BAJEN IDE (testview.js draws it).
// python/bajen_pytest.py goes along into pytest and tells what happens, one line of JSON at a time.

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const lsp = require('./lsp');

const PROJECT = ['pytest.ini', 'tox.ini', 'setup.cfg', 'pyproject.toml', 'conftest.py', 'tests', 'test'];
const has = (dir, names) => names.some((n) => fs.existsSync(path.join(dir, n)));

// The Python project to test: the one the file you're looking at is in, else the open folder, else a folder right inside it.
function find(root, file) {
  const from = [];
  if (file && /\.pyw?$/.test(file) && file.startsWith(`${root}/`)) {
    for (let dir = path.dirname(file); dir.length >= root.length; dir = path.dirname(dir)) from.push(dir);
  }
  from.push(root);
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') from.push(path.join(root, e.name));
  } catch { /* the folder is gone */ }
  // conftest.py and test folders also sit deeper in a project, so a real project file or a .venv counts more.
  const dir = from.find((d) => has(d, ['pytest.ini', 'pyproject.toml', 'tox.ini', 'setup.cfg', '.venv', 'venv'])) || from.find((d) => has(d, PROJECT)) || root;
  return { dir, python: lsp.where('pyright', path.join(dir, 'x.py'), root).python };
}

const running = new Map(); // id -> { child, win }

function run(win, id, { dir, python, args, collect }) {
  const env = { ...process.env, BAJEN_TEST_FD: '3', PYTHONPATH: [path.join(__dirname, 'python'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter), PYTHONUNBUFFERED: '1' };
  const child = spawn(python || 'python3', ['-m', 'pytest', '-p', 'bajen_pytest', '-q', '--color=no', ...(collect ? ['--collect-only'] : []), ...args],
    { cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  running.set(id, { child, win });
  const send = (message) => { if (!win.isDestroyed()) win.webContents.send('tests:message', { id, message }); };
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { said = (said + data).slice(-8000); });
  let rest = '';
  child.stdio[3].setEncoding('utf8');
  child.stdio[3].on('data', (data) => {
    const lines = (rest + data).split('\n');
    rest = lines.pop();
    for (const line of lines) { try { send(JSON.parse(line)); } catch { /* half a line from a program that was stopped */ } }
  });
  const ended = (code) => { if (running.delete(id)) send({ kind: 'end', code, said }); };
  child.on('error', (err) => { said = err.message; ended(-1); });
  child.on('close', ended);
}

// The tests may have started programs of their own: stop the whole group, kindly first.
function stop(id) {
  const r = running.get(id);
  if (!r || !r.child.pid) return;
  const tell = (signal) => { try { process.kill(-r.child.pid, signal); } catch { /* it's gone already */ } };
  tell('SIGINT');
  setTimeout(() => { if (running.has(id)) tell('SIGKILL'); }, 3000);
}
function stopAll(win) {
  for (const [id, r] of running) if (r.win === win) { running.delete(id); try { process.kill(-r.child.pid, 'SIGKILL'); } catch { /* gone */ } }
}

module.exports = { find, run, stop, stopAll };
