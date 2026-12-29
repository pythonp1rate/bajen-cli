// BAJEN: starts language servers (they find errors and give suggestions) for BAJEN IDE. They're the same programs your
// Neovim uses, installed there with :Mason. This file only starts them and passes messages on; codelang.js talks to them.

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const SERVERS = {
  pyright: { run: ['pyright-langserver', '--stdio'], roots: ['pyrightconfig.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt'] },
  ruff: { run: ['ruff', 'server'], roots: ['ruff.toml', '.ruff.toml', 'pyproject.toml'] },
  gopls: { run: ['gopls'], roots: ['go.work', 'go.mod'] },
  bash: { run: ['bash-language-server', 'start'], roots: [] },
  typescript: { script: 'typescript-language-server/lib/cli.mjs', run: ['--stdio'], roots: ['tsconfig.json', 'jsconfig.json', 'package.json'] }, // comes with BAJEN
  tailwind: { script: '@tailwindcss/language-server/bin/tailwindcss-language-server', run: ['--stdio'], roots: [] }, // comes with BAJEN, only for projects that use Tailwind
  debugpy: { run: ['debugpy-adapter'], roots: [] }, // not a language server, but it talks the same way (debugview.js)
  lua: { run: ['lua-language-server'], roots: ['.luarc.json', '.luarc.jsonc', 'stylua.toml'] },
};

const running = new Map(); // id -> { child, win }

function program(name) {
  const mason = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'nvim/mason/bin');
  return [mason, ...(process.env.PATH || '').split(':'), path.join(os.homedir(), '.local/bin')].filter(Boolean)
    .map((folder) => path.join(folder, name)).find((file) => {
      try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; }
    });
}

// The nearest folder that uses Tailwind, or null.
function tailwindFolder(file) {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    try { if (/"(@tailwindcss\/[\w-]+|tailwindcss)"/.test(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))) return dir; } catch { /* no package.json here */ }
    if (['js', 'cjs', 'mjs', 'ts'].some((e) => fs.existsSync(path.join(dir, `tailwind.config.${e}`)))) return dir;
    if (fs.existsSync(path.join(dir, '.git')) || dir === os.homedir() || dir === path.dirname(dir)) return null;
  }
}

// The folder the server should see as the project: the nearest one with a project file, else the git project, else "top".
function where(name, file, top) {
  const server = SERVERS[name];
  if (!server) return null;
  let project = null;
  let python = null;
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (!project && server.roots.some((r) => fs.existsSync(path.join(dir, r)))) project = dir;
    if (!python) python = ['.venv', 'venv'].map((v) => path.join(dir, v, 'bin/python')).find((p) => fs.existsSync(p)) || null;
    const last = fs.existsSync(path.join(dir, '.git'));
    if (last && !project) project = dir;
    if (last || dir === os.homedir() || dir === path.dirname(dir)) break;
  }
  if (name === 'tailwind') return { root: tailwindFolder(file), python: null };
  return { root: project || (top && file.startsWith(`${top}/`) ? top : path.dirname(file)), python };
}

function start(win, id, name, root) {
  const server = SERVERS[name];
  const script = server && server.script && path.join(__dirname, '../node_modules', server.script);
  const file = script ? fs.existsSync(script) && process.execPath : server && program(server.run[0]);
  if (!file) return { error: `${server ? server.script || server.run[0] : name} isn't installed` };
  // A script runs in Electron's own Node, so it doesn't matter which Node you have.
  const child = spawn(file, script ? [script, ...server.run] : server.run.slice(1),
    { cwd: root, stdio: ['pipe', 'pipe', 'ignore'], env: script ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env });
  running.set(id, { child, win });
  const send = (channel, message) => { if (!win.isDestroyed()) win.webContents.send(channel, { id, message }); };
  let rest = Buffer.alloc(0);
  child.stdout.on('data', (data) => {
    rest = Buffer.concat([rest, data]);
    for (;;) {
      const head = rest.indexOf('\r\n\r\n');
      if (head === -1) return;
      const size = Number((rest.toString('latin1', 0, head).match(/content-length: *(\d+)/i) || [])[1]);
      if (!size) { rest = rest.subarray(head + 4); continue; }
      if (rest.length < head + 4 + size) return;
      const text = rest.toString('utf8', head + 4, head + 4 + size);
      rest = rest.subarray(head + 4 + size);
      try { send('lsp:message', JSON.parse(text)); } catch { /* not for us */ }
    }
  });
  const ended = () => { if (running.delete(id)) send('lsp:ended'); };
  child.on('error', ended);
  child.on('exit', ended);
  child.stdin.on('error', () => {});
  return { ok: true, pid: process.pid, tsserver: name === 'typescript' ? path.join(__dirname, '../node_modules/typescript/lib/tsserver.js') : undefined };
}

function send(id, message) {
  const s = running.get(id);
  if (!s) return;
  const body = Buffer.from(JSON.stringify(message));
  s.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
  s.child.stdin.write(body);
}

function stop(id) {
  const s = running.get(id);
  if (!s) return;
  running.delete(id);
  s.child.kill();
}
const stopAll = (win) => { for (const [id, s] of running) if (s.win === win) stop(id); };

module.exports = { where, start, send, stop, stopAll };
