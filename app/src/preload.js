// The safe bridge between the window (renderer.js) and the main part (main.js).
// Every terminal call names its tab, so each tab talks to its own shell.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('bajen', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  start: (id, cols, rows, cwdFrom, logsOf) => ipcRenderer.send('term:start', { id, cols, rows, cwdFrom, logsOf }),
  // Neovim, for the editor in IDE mode.
  nvimStart: (id, cols, rows, cwd, file) => ipcRenderer.invoke('nvim:start', { id, cols, rows, cwd, file }),
  nvimSend: (id, message) => ipcRenderer.send('nvim:send', { id, message }),
  onNvim: (callback) => ipcRenderer.on('nvim:message', (_event, msg) => callback(msg.id, msg.message)),
  input: (id, data) => ipcRenderer.send('term:input', { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send('term:resize', { id, cols, rows }),
  close: (id) => ipcRenderer.send('term:close', { id }),
  info: (id) => ipcRenderer.invoke('term:info', { id }),
  folder: (id) => ipcRenderer.invoke('term:folder', { id }),
  listFolder: (dir) => ipcRenderer.invoke('fs:list', { dir }),
  checkFile: (file) => ipcRenderer.invoke('fs:check', { file }),
  create: (target, dir) => ipcRenderer.invoke('fs:create', { target, dir }),
  rename: (from, to) => ipcRenderer.invoke('fs:rename', { from, to }),
  // The Git view (only looks, never changes a project).
  gitFind: (start) => ipcRenderer.invoke('git:find', start),
  gitProjects: (folders) => ipcRenderer.invoke('git:projects', folders),
  gitOverview: (repo, count) => ipcRenderer.invoke('git:overview', repo, count),
  gitLog: (repo, ref, count) => ipcRenderer.invoke('git:log', repo, ref, count),
  gitFiles: (repo, hash) => ipcRenderer.invoke('git:files', repo, hash),
  gitDiff: (repo, what) => ipcRenderer.invoke('git:diff', repo, what),
  // The Docker view.
  dockerList: () => ipcRenderer.invoke('docker:list'),
  dockerAct: (action, id) => ipcRenderer.invoke('docker:act', action, id),
  openExternal: (url) => ipcRenderer.send('open:external', url),
  onData: (callback) => ipcRenderer.on('term:data', (_event, msg) => callback(msg.id, msg.data)),
  onExit: (callback) => ipcRenderer.on('term:exit', (_event, msg) => callback(msg.id)),
  copy: (text) => ipcRenderer.send('clipboard:write', text),
  paste: () => ipcRenderer.invoke('clipboard:read'),
  newWindow: () => ipcRenderer.send('window:new'),
  closeWindow: () => ipcRenderer.send('window:close'),
  // Where a file dragged into the window lives on disk (for drag and drop).
  pathOf: (file) => webUtils.getPathForFile(file),
});
