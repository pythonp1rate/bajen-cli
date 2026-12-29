// BAJEN: starts the Python behind a notebook (python/bajen_kernel.py) and passes messages. notebookview.js draws it.
// Nothing starts until you run a cell.

const { spawn, execFile } = require('child_process');
const path = require('path');
const lsp = require('./lsp');

const running = new Map(); // id -> { child, win }
const works = (python) => new Promise((resolve) => execFile(python, ['-c', 'import ipykernel, jupyter_client'], { timeout: 20000, cwd: '/' }, (err) => resolve(!err)));

// The project's own Python if it has ipykernel, else the one you get in a terminal.
async function start(win, id, file, root) {
  const own = lsp.where('pyright', file, root).python;
  let python = null;
  for (const p of [own, 'python3', 'python'].filter(Boolean)) if (await works(p)) { python = p; break; }
  if (win.isDestroyed()) return { error: 'Closed' };
  if (!python) return { error: `Notebooks need ipykernel. In the terminal, in ${path.basename(path.dirname(file))}:\n\nuv pip install ipykernel` };
  const child = spawn(python, [path.join(__dirname, 'python/bajen_kernel.py')], { cwd: path.dirname(file), env: { ...process.env, BAJEN_FD: '3', PYTHONDONTWRITEBYTECODE: process.env.PYTHONDONTWRITEBYTECODE || '' }, stdio: ['pipe', 'ignore', 'pipe', 'pipe'] });
  running.set(id, { child, win });
  const send = (message) => { if (!win.isDestroyed()) win.webContents.send('notebook:message', { id, message }); };
  let said = '';
  child.stderr.on('data', (d) => { said = (said + d).slice(-3000); });
  child.stdin.on('error', () => {});
  child.stdio[3].setEncoding('utf8');
  let rest = '';
  child.stdio[3].on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const line of lines) { try { send(JSON.parse(line)); } catch { /* half a line */ } }
  });
  const ended = () => { if (running.delete(id)) send({ kind: 'ended', said }); };
  child.on('error', ended);
  child.on('close', ended);
  return { python: python === own ? path.relative(root || path.dirname(file), own).split(path.sep).slice(0, -2).join('/') || own : 'your usual Python', own: python === own };
}
function send(id, message) { const r = running.get(id); if (r) r.child.stdin.write(`${JSON.stringify(message)}\n`); }
function stop(id) {
  const r = running.get(id);
  if (!r) return;
  running.delete(id);
  r.child.stdin.end(); // it closes the kernel itself, and gets a push if it's stuck
  const late = setTimeout(() => r.child.kill('SIGTERM'), 5000);
  r.child.on('exit', () => clearTimeout(late));
}
const stopAll = (win) => { for (const [id, r] of running) if (r.win === win) stop(id); };
module.exports = { start, send, stop, stopAll };
