// BAJEN: the "main" part of the app.
// It opens the window and runs one shell (fish) per tab behind the scenes.
// What you see inside the window is drawn by renderer.js.

const { app, BrowserWindow, Menu, ipcMain, clipboard, shell } = require('electron');
const path = require('path');
const { fork } = require('child_process');
const fs = require('fs');
const os = require('os');
const net = require('net');
const pty = require('node-pty');
const git = require('./git');
const docker = require('./docker');
const search = require('./search');
const lsp = require('./lsp');
const tests = require('./tests');
const themes = require('./themes');
const live = require('./live');
const database = require('./database');
const notebook = require('./notebook');

const APP_DIR = path.join(__dirname, '..');

app.setName('bajen');
database.setStore(process.env.BAJEN_TEST_STATE ? `${process.env.BAJEN_TEST_STATE}.databases` : path.join(app.getPath('userData'), 'databases.json'));
themes.setDownloads(process.env.BAJEN_TEST_THEMES || path.join(app.getPath('userData'), 'themes'));

// ---------- settings ----------

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const iconsFor = (id, light) => { try { return id ? themes.loadIcons(id, light) : null; } catch (err) { console.error(`bajen: ${err.message}`); return null; } };

function loadSettings() {
  const config = readJson(process.env.BAJEN_TEST_CONFIG || path.join(APP_DIR, 'config.json'));
  // A theme from Cursor can disappear (you removed it there): then BAJEN's own is used instead of not starting.
  const themeNamed = (name, spare) => { try { return themes.load(name); } catch (err) { console.error(`bajen: ${err.message}`); return themes.load(spare); } };
  const theme = themeNamed(config.theme, 'clawd-snow-day');
  const ideTheme = config.ideTheme ? themeNamed(config.ideTheme, 'ayu-mirage') : theme; // BAJEN IDE can have its own

  let logo = '';
  try {
    logo = fs.readFileSync(path.resolve(APP_DIR, process.env.BAJEN_TEST_LOGO || config.logo), 'utf8');
  } catch {
    logo = 'BAJEN\n';
  }
  // The logo in BAJEN IDE, shown while no file is open.
  let ideLogo = '';
  try {
    ideLogo = fs.readFileSync(path.resolve(APP_DIR, config.ideLogo || '../logos/ide-logo.txt'), 'utf8');
  } catch {
    ideLogo = logo;
  }
  return {
    config,
    configFile: path.join(APP_DIR, 'config.json'),
    theme,
    ideTheme,
    icons: iconsFor(config.iconTheme, ideTheme.light),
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

// "command" is [program, arguments, extra environment] for a tab that runs something other than your shell (container
// logs, or a program you're debugging).
function startShell(win, id, cols, rows, cwd, command) {
  const { config } = loadSettings();
  const [program, args, extra = {}] = command || [findShell(config.shell), []];
  const env = terminalEnv();
  for (const [name, value] of Object.entries(extra)) if (value === null) delete env[name]; else env[name] = String(value);
  const startIn = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const proc = pty.spawn(program, args, { name: 'xterm-256color', cols, rows, cwd: startIn, env });

  proc.onData((data) => {
    if (!win.isDestroyed()) win.webContents.send('term:data', { id, data });
  });
  proc.onExit(() => {
    terminals.delete(id);
    if (!win.isDestroyed()) win.webContents.send('term:exit', { id });
  });

  terminals.set(id, { proc, win });
}

// ---------- Neovim (the editor in BAJEN IDE) ----------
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

// ---------- where you were: open files, folders and panel sizes in BAJEN IDE ----------
// Kept in ~/.config/bajen/session.json, written while you work. "rememberSession": false in config.json turns it off.
// Test windows leave your real file alone; BAJEN_TEST_STATE names one of their own.

const sessionFile = () => process.env.BAJEN_TEST_STATE || (process.env.BAJEN_SNAPSHOT ? null : path.join(app.getPath('userData'), 'session.json'));
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
let session = null;
function getSession() {
  if (!session) {
    try { session = readJson(sessionFile()); } catch { session = {}; } // none yet
    if (!isObject(session)) session = {};
    if (!isObject(session.folders)) session.folders = {};
  }
  return session;
}

ipcMain.on('session:save', (_event, { here, ...general }) => {
  if (!sessionFile()) return;
  const old = getSession();
  const folders = { ...old.folders };
  if (general.folder && here) folders[general.folder] = { ...here, used: Date.now() };
  // The 50 folders used last are enough.
  const kept = Object.entries(folders).sort((a, b) => (b[1].used || 0) - (a[1].used || 0)).slice(0, 50);
  session = { ...general, folders: Object.fromEntries(kept) };
  try {
    fs.mkdirSync(path.dirname(sessionFile()), { recursive: true });
    fs.writeFileSync(`${sessionFile()}.new`, JSON.stringify(session, null, 2), { mode: 0o600 });
    fs.renameSync(`${sessionFile()}.new`, sessionFile()); // all or nothing, so it's never half written
  } catch (err) {
    console.error(`bajen: couldn't save where you were: ${err.message}`);
  }
});

// ---------- the settings page (settings.js) ----------
// Only these can be changed from there, and only to something that makes sense.
const between = (min, max) => (v) => typeof v === 'number' && v >= min && v <= max;
const yesNo = (v) => typeof v === 'boolean';
const words = (max) => (v) => typeof v === 'string' && v.length <= max && !/["\\\n\r]/.test(v);
const themeNames = () => fs.readdirSync(path.join(APP_DIR, 'themes')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const isTheme = (v) => themeNames().includes(v);
const SETTINGS = {
  fontSize: between(7, 40), editorFontSize: between(7, 40), fontFamily: (v) => words(80)(v) && !!v.trim(), editorFontFamily: (v) => words(80)(v) && !!v.trim(),
  autoSave: yesNo, formatOnSave: yesNo, wordWrap: yesNo, minimap: yesNo, autoFetch: yesNo, copyOnSelect: yesNo, rememberSession: yesNo, animatedBackground: yesNo,
  theme: isTheme, ideTheme: (v) => themes.known('themes', v), pokemon: (v) => Array.isArray(v) && v.length <= 20 && v.every((n) => /^[\w-]{1,40}(:shiny)?$/.test(n)),
  pokemonSize: (v) => ['nano', 'small', 'medium', 'large'].includes(v), pokemonTheme: (v) => ['none', 'forest', 'castle', 'beach'].includes(v), iconTheme: (v) => v === '' || themes.known('iconThemes', v), subtitle: words(80), split: (v) => ['off', 'right', 'down'].includes(v),
};
ipcMain.handle('settings:themes', () => themeNames());

// ---------- the theme picker (themes.js) ----------
const theme = async (work, name) => { try { return { [name]: await work() }; } catch (err) { return { error: err.message }; } };
ipcMain.handle('themes:list', (_event, kind) => themes.list(kind === 'icons' ? 'iconThemes' : 'themes'));
ipcMain.handle('themes:get', (_event, id) => theme(() => themes.load(String(id)), 'theme'));
ipcMain.handle('themes:icons', (_event, id, light) => theme(() => themes.loadIcons(String(id), light), 'icons'));
ipcMain.handle('themes:search', (_event, words) => theme(() => themes.search(words), 'found'));
ipcMain.handle('pokemon:list', () => themes.pokemon());
ipcMain.handle('snippets:list', () => themes.snippets());
ipcMain.handle('themes:install', (_event, namespace, extension) => theme(() => themes.install(namespace, extension), 'got'));

// ---------- Postgres (database.js) ----------
ipcMain.handle('db:list', (_event, root) => theme(() => database.list(root), 'list'));
ipcMain.handle('db:add', (_event, address) => theme(() => database.add(String(address)), 'ok'));
ipcMain.handle('db:forget', (_event, id) => theme(() => database.forget(id), 'ok'));
ipcMain.handle('db:tables', (_event, id) => theme(() => database.tables(id), 'tables'));
ipcMain.handle('db:query', (_event, id, sql, write) => database.query(id, sql, write === true).catch((err) => ({ error: err.message })));

// ---------- notebooks (notebook.js) ----------
ipcMain.handle('notebook:start', (event, id, file, root) => notebook.start(BrowserWindow.fromWebContents(event.sender), id, file, root).catch((err) => ({ error: err.message })));
ipcMain.on('notebook:send', (_event, id, message) => notebook.send(id, message));
ipcMain.on('notebook:stop', (_event, id) => notebook.stop(id));

// ---------- Live Server for HTML files (live.js) ----------
ipcMain.handle('live:start', async (event, root, page) => {
  try {
    const res = await live.start(BrowserWindow.fromWebContents(event.sender), root, page);
    if (!process.env.BAJEN_TEST_STATE) shell.openExternal(res.url);
    return res;
  } catch (err) { return { error: err.message }; }
});
ipcMain.handle('live:stop', (event) => live.stop(BrowserWindow.fromWebContents(event.sender)));

// ---------- Prettier (prettier.js), a program of its own that starts the first time it's needed ----------
let tidier = null;
const tidying = new Map(); // number -> answers the window
let tidyNumber = 0;
function startTidier() {
  const child = fork(path.join(__dirname, 'prettier.js'), { stdio: 'ignore' });
  const over = () => { if (tidier === child) tidier = null; for (const [id, t] of tidying) if (t.child === child) { tidying.delete(id); t.done({ error: 'Prettier stopped' }); } };
  child.on('message', ({ id, answer }) => { const t = tidying.get(id); tidying.delete(id); if (t) t.done(answer); });
  child.on('exit', over);
  child.on('error', over);
  return child;
}
ipcMain.handle('prettier:format', (_event, what) => new Promise((resolve) => {
  if (!tidier) tidier = startTidier();
  const child = tidier;
  const id = ++tidyNumber;
  const slow = setTimeout(() => child.kill('SIGKILL'), 20000);
  tidying.set(id, { child, done: (answer) => { clearTimeout(slow); resolve(answer); } });
  child.send({ id, ...what });
}));
app.on('will-quit', () => { if (tidier) tidier.kill(); });
ipcMain.handle('settings:set', (_event, name, value) => {
  try {
    if (!Object.hasOwn(SETTINGS, name) || !SETTINGS[name](value)) return { error: "That doesn't work here" };
    const file = process.env.BAJEN_TEST_CONFIG || path.join(APP_DIR, 'config.json');
    const config = readJson(file); // read again: you may have changed it yourself meanwhile
    config[name] = value;
    fs.writeFileSync(`${file}.new`, `${JSON.stringify(config, null, 2)}\n`);
    fs.renameSync(`${file}.new`, file);
    return { ok: true };
  } catch (err) {
    return { error: `config.json couldn't be changed: ${err.message}` };
  }
});

let firstWindow = true; // only the first window opens where you left off
ipcMain.handle('settings:get', () => {
  const settings = loadSettings();
  const remember = settings.config.rememberSession !== false && !!sessionFile();
  const reopen = remember && firstWindow;
  firstWindow = false;
  return { ...settings, remember, reopen, session: remember ? getSession() : { folders: {} } };
});

ipcMain.on('term:start', (event, { id, cols, rows, cwdFrom, logsOf, folder, run }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && run && !terminals.has(id)) { startShell(win, id, cols, rows, run.cwd, [run.args[0], run.args.slice(1), run.env]); return; }
  if (win && !terminals.has(id)) startShell(win, id, cols, rows, cwdFrom ? folderOf(cwdFrom) : folder, logsOf ? docker.logsCommand(logsOf) : null);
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

// ---------- files (for BAJEN IDE: the sidebar and the editor) ----------

// The contents of one folder: folders first, then files, both A to Z.
ipcMain.handle('fs:list', (_event, { dir }) => {
  try {
    const stamp = fs.statSync(dir).mtimeMs; // read first, so a change made meanwhile is noticed later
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
    return { entries, stamp };
  } catch (err) {
    return { error: err.message, entries: [] };
  }
});

// When something was last added, removed or renamed in each of these folders (null: the folder is gone).
ipcMain.handle('fs:stamps', (_event, dirs) => dirs.map((dir) => {
  try { return fs.statSync(dir).mtimeMs; } catch { return null; }
}));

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

// The text of a file, for the editor in BAJEN IDE. The stamp says which version of the file it was.
ipcMain.handle('fs:read', (_event, file) => {
  try {
    const stat = fs.statSync(file);
    if (stat.size > 5 * 1024 * 1024) return { error: 'This file is over 5 MB, too big to open here.' };
    const data = fs.readFileSync(file);
    const text = data.toString('utf8');
    // Saving would damage a file with another text encoding.
    if (!Buffer.from(text).equals(data)) return { error: "This file isn't UTF-8 text. Open it in Neovim mode instead (Ctrl+Shift+X)." };
    return { text, stamp: stat.mtimeMs };
  } catch (err) {
    return { error: err.message };
  }
});

// Saves a file, unless something else has changed it since it was read ("stamp"; null saves anyway).
ipcMain.handle('fs:write', (_event, { file, text, stamp }) => {
  try {
    let now = null;
    try { now = fs.statSync(file).mtimeMs; } catch { /* it's gone */ }
    if (stamp !== null && now !== stamp) return { changed: true };
    fs.writeFileSync(file, text);
    return { stamp: fs.statSync(file).mtimeMs };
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

// Move a file or folder to the trash, so you can get it back from there. Never deletes for good.
ipcMain.handle('fs:trash', async (_event, { target }) => {
  try {
    fs.lstatSync(target);
    await shell.trashItem(target);
    return { ok: true };
  } catch (err) {
    return { error: err.code === 'ENOENT' ? "It isn't there any more." : "It couldn't be moved to the trash, so nothing was deleted." };
  }
});

// ---------- finding files and text (see search.js) ----------

ipcMain.handle('find:files', (event, root) => search.files(event.sender.id, root).catch((err) => ({ error: err.message })));
ipcMain.handle('find:todos', (event, root) => search.todos(event.sender.id, root).catch((err) => ({ error: err.message })));
ipcMain.handle('find:text', (event, root, query) => search.text(event.sender.id, root, query).catch((err) => ({ error: err.message })));

ipcMain.handle('find:replace', (event, root, what) => search.replace(event.sender.id, root, what).catch((err) => ({ error: err.message })));
ipcMain.handle('find:undo', (event) => search.undo(event.sender.id));

// ---------- git (for the Git view in the side panel, see git.js) ----------

const answer = (promise, name) => promise.then((value) => (name ? { [name]: value } : value)).catch((err) => ({ error: err.message }));
ipcMain.handle('git:find', (_event, start) => git.find(start));
ipcMain.handle('git:projects', (_event, folders) => git.projects(folders));
ipcMain.handle('git:marks', (_event, folders) => git.marks(folders).catch(() => []));
ipcMain.handle('git:overview', (_event, repo, count) => answer(git.overview(repo, count)));
ipcMain.handle('git:log', (_event, repo, ref, count) => answer(git.log(repo, ref, count), 'list'));
ipcMain.handle('git:files', (_event, repo, hash) => answer(git.files(repo, hash), 'list'));
ipcMain.handle('git:stage', (_event, repo, files, on) => answer(git.stage(repo, files, on), 'done'));
ipcMain.handle('git:commit', (_event, repo, message, all) => answer(git.commit(repo, message, all), 'done'));
ipcMain.handle('git:sync', (_event, repo, how) => answer(git.sync(repo, how), 'done'));
// Asks what's new online by itself, like Cursor. At most every 3 minutes per project, however many windows are open;
// after a "no" (no network, a password needed) it waits longer.
const fetched = new Map(); // project -> when it may be asked again
ipcMain.handle('git:autofetch', async (_event, repo) => {
  if (process.env.BAJEN_TEST_STATE && !process.env.BAJEN_TEST_FETCH) return { skipped: true }; // tests leave the network alone
  if (typeof repo !== 'string' || Date.now() < (fetched.get(repo) || 0)) return { skipped: true };
  fetched.set(repo, Date.now() + 175000);
  const res = await answer(git.autoFetch(repo), 'done');
  if (res.error) fetched.set(repo, Date.now() + 900000);
  return res;
});
ipcMain.handle('git:base', (_event, file) => answer(git.base(file), 'text'));
ipcMain.handle('git:blame', (_event, file, line, text) => answer(git.blame(file, line, text)));
ipcMain.handle('git:diff', (_event, repo, what) => answer(git.diff(repo, what), 'text'));

ipcMain.handle('git:sides', (_event, repo, what) => answer(git.sides(repo, what), 'sides'));

// ---------- Python tests (see tests.js) ----------

ipcMain.handle('tests:find', (_event, root, file) => tests.find(root, file));
ipcMain.on('tests:run', (event, id, what) => tests.run(BrowserWindow.fromWebContents(event.sender), id, what));
ipcMain.on('tests:stop', (_event, id) => tests.stop(id));

// ---------- language servers for BAJEN IDE (see lsp.js) ----------

ipcMain.handle('lsp:where', (_event, name, file, top) => lsp.where(name, file, top));
ipcMain.handle('lsp:start', (event, id, name, root) => lsp.start(BrowserWindow.fromWebContents(event.sender), id, name, root));
ipcMain.on('lsp:send', (_event, id, message) => lsp.send(id, message));
ipcMain.on('lsp:stop', (_event, id) => lsp.stop(id));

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
// Windows with text that isn't saved: closing one asks first (renderer.js shows the question).
const unsaved = new WeakSet();
ipcMain.on('window:unsaved', (event, any) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) unsaved[any ? 'add' : 'delete'](win);
});
ipcMain.on('window:close-now', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) { unsaved.delete(win); win.close(); }
});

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
      plugins: true, // Chromium's own PDF viewer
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

  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1)); // undo a zoom from before
  win.on('close', (event) => {
    if (!unsaved.has(win) || win.webContents.isCrashed()) return;
    event.preventDefault();
    win.show();
    win.webContents.send('window:closing');
  });
  win.on('closed', () => {
    lsp.stopAll(win);
    tests.stopAll(win);
    live.stop(win);
    notebook.stopAll(win);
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
      unsaved.delete(win);
      app.quit();
    }, Number(process.env.BAJEN_SNAPSHOT_DELAY || 4000));
  }
  return win;
}

app.whenReady().then(() => {
  // Electron's own hidden menu has shortcuts that zoom, reload or close the whole window. Keep only copy, paste and so on.
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }]));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
