// BAJEN: the "main" part of the app.
// It opens the window and runs one shell (fish) per tab behind the scenes.
// What you see inside the window is drawn by renderer.js.

const { app, BrowserWindow, ipcMain, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const pty = require('node-pty');
const git = require('./git');
const docker = require('./docker');

const APP_DIR = path.join(__dirname, '..');

app.setName('bajen');

// ---------- settings ----------

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function loadSettings() {
  const config = readJson(path.join(APP_DIR, 'config.json'));
  const themeNamed = (name) => readJson(path.join(APP_DIR, 'themes', `${name}.json`));
  const theme = themeNamed(config.theme);
  const ideTheme = config.ideTheme ? themeNamed(config.ideTheme) : theme; // IDE mode can have its own

  let logo = '';
  try {
    logo = fs.readFileSync(path.resolve(APP_DIR, process.env.BAJEN_TEST_LOGO || config.logo), 'utf8');
  } catch {
    logo = 'BAJEN\n';
  }
  // The logo in IDE mode, shown while no file is open.
  let ideLogo = '';
  try {
    ideLogo = fs.readFileSync(path.resolve(APP_DIR, config.ideLogo || '../logos/ide-logo.txt'), 'utf8');
  } catch {
    ideLogo = logo;
  }
  return {
    config,
    theme,
    ideTheme,
    logo,
    ideLogo,
    testInput: process.env.BAJEN_TEST_INPUT || '',
    testTabs: Number(process.env.BAJEN_TEST_TABS || 0),
    testSwitchTo: Number(process.env.BAJEN_TEST_SWITCH_TO || 0),
    testIde: process.env.BAJEN_TEST_IDE || '',
    testAction: process.env.BAJEN_TEST_ACTION || '',
  };
}

// "bajen --split" starts the first window split side by side, "bajen --split down" one above the other,
// and "bajen --split off" not split (even if config.json says so). "--split=down" works too.
function splitFromLaunch(argv) {
  const i = argv.findIndex((a) => a === '--split' || a.startsWith('--split='));
  if (i === -1) return null;
  const value = argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  return ['right', 'down', 'off'].includes(value) ? value : 'right';
}
let launchSplit = splitFromLaunch(process.argv);

function findShell(wanted) {
  const candidates = [wanted, process.env.SHELL, '/usr/bin/fish', '/bin/bash'];
  for (const c of candidates) {
    if (!c) continue;
    const full = c.includes('/') ? c : `/usr/bin/${c}`;
    if (fs.existsSync(full)) return full;
  }
  return '/bin/sh';
}

// ---------- terminals (one per tab) ----------

const terminals = new Map(); // tab id -> { proc, win }

function terminalEnv() {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'bajen' };
  // Things only kitty understands: don't let the shell think it's inside kitty.
  delete env.KITTY_WINDOW_ID;
  delete env.KITTY_PID;
  return env;
}

// "command" is [program, arguments] for a tab that runs something other than your shell (container logs).
function startShell(win, id, cols, rows, cwd, command) {
  const { config } = loadSettings();
  const [program, args] = command || [findShell(config.shell), []];
  const startIn = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const proc = pty.spawn(program, args, { name: 'xterm-256color', cols, rows, cwd: startIn, env: terminalEnv() });

  proc.onData((data) => {
    if (!win.isDestroyed()) win.webContents.send('term:data', { id, data });
  });
  proc.onExit(() => {
    terminals.delete(id);
    if (!win.isDestroyed()) win.webContents.send('term:exit', { id });
  });

  terminals.set(id, { proc, win });
}

// ---------- Neovim (the editor in IDE mode) ----------
// It's your own Neovim with your own config, in a terminal like any other. The extras are nvim-bridge.lua,
// which talks to BAJEN over a private socket so the file tabs and status line follow along, and
// nvim-look.lua, which gives it BAJEN's colours.

function findNvim() {
  const folders = [...(process.env.PATH || '').split(':'), path.join(os.homedir(), '.local/bin'), '/usr/local/bin', '/usr/bin'];
  return folders.filter(Boolean).map((f) => path.join(f, 'nvim')).find((f) => {
    try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; }
  });
}

ipcMain.handle('nvim:start', async (event, { id, cols, rows, cwd, file }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const nvim = findNvim();
  if (!nvim) return { error: "Neovim isn't installed (BAJEN can't find nvim)" };
  try {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bajen-')); // only you can open it
    const socket = path.join(folder, 'nvim.sock');
    const t = { proc: null, win, connection: null, waiting: [] };

    const server = net.createServer((connection) => {
      if (t.connection) { connection.destroy(); return; }
      t.connection = connection;
      connection.setEncoding('utf8');
      connection.on('error', () => {});
      let rest = '';
      connection.on('data', (data) => {
        const lines = (rest + data).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          if (!win.isDestroyed()) win.webContents.send('nvim:message', { id, message: JSON.parse(line) });
        }
      });
      for (const line of t.waiting) connection.write(line);
      t.waiting = [];
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(socket, resolve));

    t.cleanUp = () => {
      if (t.connection) t.connection.destroy();
      server.close();
      fs.rmSync(folder, { recursive: true, force: true });
    };

    const env = { ...terminalEnv(), BAJEN_SOCKET: socket, BAJEN_BRIDGE: path.join(__dirname, 'nvim-bridge.lua'),
      BAJEN_THEME: JSON.stringify(loadSettings().ideTheme) }; // for nvim-look.lua
    const args = ['--cmd', 'lua dofile(vim.env.BAJEN_BRIDGE)', ...(file ? ['--', file] : [])];
    const startIn = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
    t.proc = pty.spawn(nvim, args, { name: 'xterm-256color', cols, rows, cwd: startIn, env });
    t.proc.onData((data) => {
      if (!win.isDestroyed()) win.webContents.send('term:data', { id, data });
    });
    t.proc.onExit(() => {
      terminals.delete(id);
      t.cleanUp();
      if (!win.isDestroyed()) win.webContents.send('term:exit', { id });
    });
    terminals.set(id, t);
    return { ok: true };
  } catch (err) {
    return { error: `Neovim didn't start: ${err.message}` };
  }
});

ipcMain.on('nvim:send', (_event, { id, message }) => {
  const t = terminals.get(id);
  if (!t || !t.waiting) return;
  const line = JSON.stringify(message) + '\n';
  if (t.connection) t.connection.write(line);
  else t.waiting.push(line);
});

// The folder a tab's shell is in right now (Linux keeps it at /proc/<pid>/cwd).
function folderOf(id) {
  const t = terminals.get(id);
  if (!t) return null;
  try {
    return fs.readlinkSync(`/proc/${t.proc.pid}/cwd`);
  } catch {
    return null;
  }
}

// The git branch of a folder, if it's inside a git repository (read straight from .git/HEAD).
function branchOf(folder) {
  let dir = folder;
  while (dir && dir !== path.dirname(dir)) {
    const head = path.join(dir, '.git', 'HEAD');
    if (fs.existsSync(head)) {
      const text = fs.readFileSync(head, 'utf8').trim();
      return text.startsWith('ref: ') ? text.replace(/^ref: refs\/heads\//, '') : text.slice(0, 7);
    }
    dir = path.dirname(dir);
  }
  return null;
}

ipcMain.handle('settings:get', () => loadSettings());

ipcMain.on('term:start', (event, { id, cols, rows, cwdFrom, logsOf }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !terminals.has(id)) startShell(win, id, cols, rows, cwdFrom ? folderOf(cwdFrom) : null, logsOf ? docker.logsCommand(logsOf) : null);
});

ipcMain.on('term:input', (_event, { id, data }) => {
  const t = terminals.get(id);
  if (t) t.proc.write(data);
});

ipcMain.on('term:resize', (_event, { id, cols, rows }) => {
  const t = terminals.get(id);
  if (t && cols > 0 && rows > 0) t.proc.resize(cols, rows);
});

function endTerminal(id) {
  const t = terminals.get(id);
  if (!t) return;
  t.proc.kill();
  if (t.cleanUp) t.cleanUp();
  terminals.delete(id);
}
ipcMain.on('term:close', (_event, { id }) => endTerminal(id));

// ---------- files (for the IDE mode: the sidebar and the editor) ----------

// The contents of one folder: folders first, then files, both A to Z.
ipcMain.handle('fs:list', (_event, { dir }) => {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.name !== '.git')
      .slice(0, 3000)
      .map((e) => {
        const full = path.join(dir, e.name);
        let isDir = e.isDirectory();
        if (e.isSymbolicLink()) {
          try { isDir = fs.statSync(full).isDirectory(); } catch { isDir = false; }
        }
        return { name: e.name, path: full, dir: isDir, hidden: e.name.startsWith('.') };
      });
    entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
    return { entries };
  } catch (err) {
    return { error: err.message, entries: [] };
  }
});

// Check a file before the editor opens it. Refuses pictures and other non-text files, and very large ones.
ipcMain.handle('fs:check', (_event, { file }) => {
  try {
    const stat = fs.statSync(file);
    if (stat.size > 5 * 1024 * 1024) return { error: 'This file is over 5 MB, too big to open here.' };
    const buf = fs.readFileSync(file);
    if (buf.subarray(0, 8000).includes(0)) return { error: "This isn't a text file, so it can't be opened in the editor." };
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

// Make a new, empty file or folder. Refuses if something with that name is already there.
ipcMain.handle('fs:create', (_event, { target, dir }) => {
  try {
    if (fs.existsSync(target)) return { error: `"${path.basename(target)}" already exists here.` };
    if (dir) fs.mkdirSync(target, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, '', { flag: 'wx' });
    }
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

// Rename (or move) a file or folder. Refuses to overwrite something that's already there.
ipcMain.handle('fs:rename', (_event, { from, to }) => {
  try {
    if (from === to) return { ok: true };
    if (fs.existsSync(to)) return { error: `"${path.basename(to)}" already exists here.` };
    fs.renameSync(from, to);
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

// ---------- git (for the Git view in the side panel, see git.js) ----------

const answer = (promise, name) => promise.then((value) => (name ? { [name]: value } : value)).catch((err) => ({ error: err.message }));
ipcMain.handle('git:find', (_event, start) => git.find(start));
ipcMain.handle('git:projects', (_event, folders) => git.projects(folders));
ipcMain.handle('git:overview', (_event, repo, count) => answer(git.overview(repo, count)));
ipcMain.handle('git:log', (_event, repo, ref, count) => answer(git.log(repo, ref, count), 'list'));
ipcMain.handle('git:files', (_event, repo, hash) => answer(git.files(repo, hash), 'list'));
ipcMain.handle('git:diff', (_event, repo, what) => answer(git.diff(repo, what), 'text'));

// ---------- Docker (for the Docker view in the side panel, see docker.js) ----------

ipcMain.handle('docker:list', () => answer(docker.list(), 'list'));
ipcMain.handle('docker:act', (_event, action, id) => answer(docker.act(action, id), 'done'));

ipcMain.on('open:external', (_event, url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.handle('term:folder', (_event, { id }) => folderOf(id));

// What the status bar and tab title show: folder, git branch, and the program running in the tab.
ipcMain.handle('term:info', (_event, { id }) => {
  const t = terminals.get(id);
  if (!t) return null;
  const folder = folderOf(id);
  return {
    folder,
    home: os.homedir(),
    branch: folder ? branchOf(folder) : null,
    program: t.proc.process,
  };
});

ipcMain.on('clipboard:write', (_event, text) => clipboard.writeText(text));
ipcMain.handle('clipboard:read', () => clipboard.readText());
ipcMain.on('window:new', () => createWindow());
ipcMain.on('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close());

// ---------- window ----------

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 640,
    title: 'BAJEN',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Only the first window uses the launch option; Ctrl+Shift+N windows follow config.json.
  const split = launchSplit;
  launchSplit = null;
  win.loadFile(path.join(__dirname, 'index.html'), split ? { query: { split } } : {});
  // Web links (from the terminal or a Markdown preview) open in your normal browser, never inside BAJEN.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.on('closed', () => {
    for (const [id, t] of terminals) {
      if (t.win === win) endTerminal(id);
    }
  });

  // Test helper: BAJEN_SNAPSHOT=/some/file.png takes a picture of the window and quits,
  // and prints the window's own messages (errors and warnings) here.
  if (process.env.BAJEN_SNAPSHOT) {
    win.webContents.on('console-message', (event, level, message) => {
      const text = event.message ?? message;
      fs.appendFileSync(`${process.env.BAJEN_SNAPSHOT}.log`, `[window] ${text}\n`);
    });
    // BAJEN_TEST_KEYS="i,h,i,Escape,:,w,Enter" presses those keys, one by one, before the picture.
    if (process.env.BAJEN_TEST_KEYS) {
      const keys = process.env.BAJEN_TEST_KEYS.split(',');
      const startAt = Number(process.env.BAJEN_TEST_KEYS_AT || 8000);
      keys.forEach((k, i) => setTimeout(() => {
        const keyCode = k === 'comma' ? ',' : k;
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
        if (keyCode.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
      }, startAt + i * 120));
    }
    setTimeout(async () => {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.BAJEN_SNAPSHOT, image.toPNG());
      app.quit();
    }, Number(process.env.BAJEN_SNAPSHOT_DELAY || 4000));
  }
  return win;
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
