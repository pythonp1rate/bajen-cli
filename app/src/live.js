// BAJEN: a small web server for HTML files, like Live Server. The page reloads in your browser when you save.
// Only this computer can reach it, it only reads files inside the folder, and it never gives out hidden files (.env, .git).

const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp3: 'audio/mpeg', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', wasm: 'application/wasm', xml: 'text/xml; charset=utf-8' };
const RELOAD = '<script>new EventSource("/__bajen_reload").onmessage = () => location.reload();</script>';
const servers = new Map(); // window -> { server, root, port, timer, pages }

const stamp = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };

function start(win, root, page) {
  stop(win);
  const s = { root: fs.realpathSync(root), port: 0, pages: new Set(), used: new Map() };
  s.server = http.createServer((req, res) => {
    const say = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
    // A website elsewhere could point its own name at this computer. Only these names are really yours.
    if (![`localhost:${s.port}`, `127.0.0.1:${s.port}`].includes(req.headers.host)) { say(403, 'No'); return; }
    if (!['GET', 'HEAD'].includes(req.method)) { say(405, 'No'); return; }
    let name;
    try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { say(400, 'No'); return; }
    if (name === '/__bajen_reload') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(':\n\n');
      s.pages.add(res);
      res.on('close', () => s.pages.delete(res));
      return;
    }
    let file = path.join(s.root, name);
    try {
      if (fs.statSync(file).isDirectory()) {
        if (!name.endsWith('/')) { res.writeHead(302, { Location: `${encodeURI(name)}/`.replace(/^\/+/, '/') }); res.end(); return; }
        file = path.join(file, 'index.html');
      }
      file = fs.realpathSync(file); // a link can lead out of the folder
    } catch { say(404, `There is no ${name}`); return; }
    const inside = path.relative(s.root, file);
    if (inside.startsWith('..') || path.isAbsolute(inside) || inside.split(path.sep).some((p) => p.startsWith('.'))) { say(404, `There is no ${name}`); return; }
    s.used.set(file, stamp(file));
    const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
    const head = { 'Content-Type': type, 'Cache-Control': 'no-store' };
    fs.readFile(file, (err, data) => {
      if (err) { say(500, err.message); return; }
      let body = data;
      if (type.startsWith('text/html')) {
        const text = data.toString('utf8');
        const at = text.toLowerCase().lastIndexOf('</body>');
        body = Buffer.from(at === -1 ? text + RELOAD : text.slice(0, at) + RELOAD + text.slice(at));
      }
      res.writeHead(200, { ...head, 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  });
  return new Promise((resolve, reject) => {
    let port = 5500;
    s.server.on('error', (err) => { if (err.code === 'EADDRINUSE' && port < 5520) s.server.listen(++port, '127.0.0.1'); else reject(err); });
    s.server.on('listening', () => {
      s.port = port;
      servers.set(win, s);
      // Look only at the files your page really uses.
      s.timer = setInterval(() => {
        let changed = false;
        for (const [file, before] of s.used) { const now = stamp(file); if (now !== before) { s.used.set(file, now); if (now) changed = true; } }
        if (changed) for (const p of s.pages) p.write('data: reload\n\n');
      }, 300);
      const name = path.relative(root, page).split(path.sep).map(encodeURIComponent).join('/');
      resolve({ port, url: `http://localhost:${port}/${name}` });
    });
    s.server.listen(port, '127.0.0.1');
  });
}
function stop(win) {
  const s = servers.get(win);
  if (!s) return;
  servers.delete(win);
  clearInterval(s.timer);
  s.server.close();
  s.server.closeAllConnections();
}
module.exports = { start, stop };
