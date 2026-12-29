// BAJEN: colour themes, file icons and snippets made for VS Code and Cursor. It reads the ones you already have there, and the
// ones you get from Open VSX (a free, open shop) through the theme picker. Only colours, pictures and fonts are used:
// code that comes with an extension is never kept or run.

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const OWN = path.join(__dirname, '../themes');
let downloads = null; // where the ones from the shop go; main.js tells
const PLACES = () => [
  downloads, path.join(os.homedir(), '.cursor/extensions'), path.join(os.homedir(), '.vscode/extensions'),
  ...['/usr/share/cursor', '/opt/Cursor', '/opt/cursor', '/usr/share/code', '/opt/visual-studio-code', '/usr/lib/code'].flatMap((d) => [`${d}/resources/app/extensions`, `${d}/extensions`]),
].filter(Boolean);

// JSON as VS Code writes it: with comments and commas at the end.
function parse(text) {
  const plain = text.replace(/^\ufeff/, '').replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ' '));
  return JSON.parse(plain.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (m) => (m[0] === '"' ? m : '')));
}
const read = (file) => parse(fs.readFileSync(file, 'utf8'));
const inside = (dir, file) => { const full = path.resolve(dir, file); return full.startsWith(`${dir}${path.sep}`) ? full : null; };

// ---------- which ones are there ----------
// An id stays the same when the extension is updated: "ext:teabyii.ayu/Ayu Mirage Bordered".
function scan(kind) {
  const found = new Map();
  for (const place of PLACES()) {
    let dirs;
    try { dirs = fs.readdirSync(place).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })); } catch { continue; } // the newest version first
    for (const name of dirs) {
      const dir = path.join(place, name);
      try {
        const about = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
        const list = about.contributes && about.contributes[kind];
        if (!Array.isArray(list)) continue;
        let words = {};
        try { words = read(path.join(dir, 'package.nls.json')); } catch { /* it has no translations */ }
        const say = (v) => String(v || '').replace(/^%(.+)%$/, (all, key) => (words[key] && words[key].message) || words[key] || all);
        for (const t of list) {
          const file = t.path && inside(dir, t.path);
          const label = say(t.label) || t.id;
          const id = `ext:${name.replace(/-\d+\.\d+.*$/, '')}/${t.id || label || t.path}`;
          if (found.has(id) && found.get(id).dir === dir && t.language) found.get(id).languages.push(t.language); // one file for several languages
          if (file && /\.(jsonc?|code-snippets)$/.test(file) && !found.has(id)) found.set(id, { id, name: label, from: say(about.displayName) || name, light: /^(vs|hc-light)$/.test(t.uiTheme || ''), file, dir, languages: [].concat(t.language || []) });
        }
      } catch { /* not an extension */ }
    }
  }
  return [...found.values()];
}
const ownNames = () => fs.readdirSync(OWN).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const show = ({ id, name, from, light }) => ({ id, name, from, light });
function list(kind) {
  const all = scan(kind).map(show).sort((a, b) => a.name.localeCompare(b.name));
  if (kind !== 'themes') return all;
  return [...ownNames().map((id) => ({ id, name: id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), from: 'BAJEN', light: false })), ...all];
}
const known = (kind, id) => typeof id === 'string' && (kind === 'themes' && ownNames().includes(id) || id.startsWith('ext:') && scan(kind).some((t) => t.id === id));

// ---------- colours ----------
const rgba = (hex) => {
  if (typeof hex !== 'string' || !/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return null;
  const h = hex.length < 6 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255));
};
const toHex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const brightness = (hex) => { const [r, g, b] = rgba(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [brightness(a), brightness(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// A theme can build on another one ("include").
function readTheme(file, dir, depth = 0) {
  const t = read(file);
  const base = t.include && depth < 5 && inside(dir, path.relative(dir, path.resolve(path.dirname(file), t.include)));
  const under = base ? readTheme(base, dir, depth + 1) : { colors: {}, tokenColors: [] };
  return { colors: { ...under.colors, ...t.colors }, tokenColors: [...under.tokenColors, ...(Array.isArray(t.tokenColors) ? t.tokenColors : [])] };
}

// The colour for a piece of code, "source.json support.type": the most exact rule wins, the last one if they're equal.
function finder(rules) {
  const flat = rules.flatMap((r) => {
    const scopes = Array.isArray(r.scope) ? r.scope : String(r.scope || '').split(',');
    return r.settings && r.settings.foreground ? scopes.map((s) => ({ parts: s.trim().split(/\s+(?:-.*)?/).filter((p) => p && p !== '>'), colour: r.settings.foreground })).filter((s) => s.parts.length) : [];
  });
  const fits = (part, scope) => scope === part || scope.startsWith(`${part}.`);
  return (stack) => {
    const scopes = stack.split(' ');
    for (let at = scopes.length - 1; at >= 0; at--) {
      let best = null, most = -1;
      for (const { parts, colour } of flat) {
        if (!fits(parts[parts.length - 1], scopes[at])) continue;
        let i = at - 1, ok = true;
        for (let p = parts.length - 2; p >= 0 && ok; p--) { while (i >= 0 && !fits(parts[p], scopes[i])) i--; ok = i-- >= 0; }
        const points = parts[parts.length - 1].split('.').length * 100 + parts.length;
        if (ok && points >= most) { best = colour; most = points; }
      }
      if (best) return best;
    }
    return null;
  };
}

const DARK = { Black: '#000000', Red: '#cd3131', Green: '#0dbc79', Yellow: '#e5e510', Blue: '#2472c8', Magenta: '#bc3fbc', Cyan: '#11a8cd', White: '#e5e5e5', BrightBlack: '#666666', BrightRed: '#f14c4c', BrightGreen: '#23d18b', BrightYellow: '#f5f543', BrightBlue: '#3b8eea', BrightMagenta: '#d670d6', BrightCyan: '#29b8db', BrightWhite: '#e5e5e5' };
const LIGHT = { ...DARK, Green: '#107c10', Yellow: '#949800', Blue: '#0451a5', Magenta: '#bc05bc', Cyan: '#0598bc', White: '#555555', BrightRed: '#cd3131', BrightGreen: '#14ce14', BrightYellow: '#b5ba00', BrightBlue: '#0451a5', BrightMagenta: '#bc05bc', BrightCyan: '#0598bc', BrightWhite: '#a5a5a5' };
const CODE = {
  comment: 'source comment.line', string: 'source string.quoted.double', escape: 'source string.quoted constant.character.escape', number: 'source constant.numeric', keyword: 'source keyword.control',
  operator: 'source keyword.operator', bracket: 'source punctuation.section', separator: 'source punctuation.separator', function: 'source entity.name.function', builtinFunction: 'source support.function',
  parameter: 'source variable.parameter', self: 'source variable.language', property: 'source variable.other.property', key: 'source.json meta.structure.dictionary.json support.type.property-name.json', type: 'source entity.name.type',
  builtinType: 'source support.type', decorator: 'source.python meta.function.decorator.python entity.name.function.decorator.python', tag: 'text.html entity.name.tag', tagBracket: 'text.html punctuation.definition.tag', attribute: 'text.html entity.other.attribute-name',
  heading: 'text.html.markdown markup.heading.markdown entity.name.section.markdown', bold: 'text.html.markdown markup.bold', link: 'text.html.markdown markup.underline.link', inlineCode: 'text.html.markdown markup.inline.raw', bullet: 'text.html.markdown markup.list.unnumbered.markdown punctuation.definition.list.begin.markdown', quote: 'text.html.markdown markup.quote',
};

// Turns a VS Code theme into one of BAJEN's (the same shape as the files in themes/).
function convert(t, light) {
  const c = t.colors;
  const plainRule = [...t.tokenColors].reverse().find((r) => !r.scope && r.settings);
  const bg = toHex(rgba(c['editor.background']) || rgba(light ? '#ffffff' : '#1e1e1e'));
  // BAJEN needs solid colours, so see-through ones are mixed with the background first.
  const solid = (hex, under = bg) => { const v = rgba(hex); if (!v) return null; const u = rgba(under), a = v[3] / 255; return toHex(v.map((x, i) => x * a + u[i] * (1 - a))); };
  const pick = (...names) => { for (const n of names) { const v = solid(c[n]); if (v) return v; } return null; };
  const fg = pick('editor.foreground') || solid(plainRule && plainRule.settings.foreground) || pick('foreground') || (light ? '#333333' : '#d4d4d4');
  const fade = (amount) => { const [f, b] = [rgba(fg), rgba(bg)]; return toHex(f.map((v, i) => v * amount + b[i] * (1 - amount))); };
  const [r, g, b] = rgba(bg);
  const terminal = { foreground: fg, background: `${bg}00`, cursor: pick('terminalCursor.foreground', 'editorCursor.foreground') || fg, cursorAccent: bg, selectionBackground: pick('editor.selectionBackground', 'terminal.selectionBackground') || fade(0.25) };
  for (const [name, standard] of Object.entries(light ? LIGHT : DARK)) terminal[name[0].toLowerCase() + name.slice(1)] = pick(`terminal.ansi${name}`) || standard;
  const accents = ['tab.activeBorderTop', 'activityBarBadge.background', 'button.background', 'tab.activeBorder', 'focusBorder', 'textLink.foreground', 'editorCursor.foreground'].map((n) => pick(n)).filter(Boolean);
  const accent = accents.find((a) => contrast(a, bg) >= 2.5) || terminal.blue;
  const colourOf = finder(t.tokenColors);
  const clear = (spare, ...names) => names.map((n) => pick(n)).find((v) => v && contrast(v, bg) >= 2.5) || spare; // also used for small icons
  const code = {};
  for (const [name, scope] of Object.entries(CODE)) code[name] = solid(colourOf(scope)) || fg;
  Object.assign(code, {
    error: clear(terminal.red, 'editorError.foreground'), warning: clear(terminal.yellow, 'editorWarning.foreground'),
    added: clear(terminal.green, 'editorGutter.addedBackground', 'gitDecoration.addedResourceForeground'), changed: clear(terminal.blue, 'editorGutter.modifiedBackground', 'gitDecoration.modifiedResourceForeground'), removed: clear(terminal.red, 'editorGutter.deletedBackground', 'gitDecoration.deletedResourceForeground'),
  });
  const git = {};
  for (const [name, key] of [['modified', 'modified'], ['staged', 'stageModified'], ['untracked', 'untracked'], ['added', 'added'], ['renamed', 'renamed'], ['deleted', 'deleted'], ['conflict', 'conflicting'], ['ignored', 'ignored']]) {
    const v = pick(`gitDecoration.${key}ResourceForeground`);
    if (v) git[name] = v;
  }
  return {
    light, backdrop: 'clawd-snow-day', accent, logoColor: fg, subtitleColor: fade(0.68), snow: { enabled: true, color: '#dfe6fa', amount: 90 }, terminal, code, git,
    window: { skyTop: bg, skyBottom: pick('sideBar.background') || bg, glass: `rgba(${r}, ${g}, ${b}, ${light ? 0.94 : 0.8})`, glassBorder: `rgba(${rgba(fg).slice(0, 3).join(', ')}, ${light ? 0.18 : 0.12})` },
  };
}

function load(id) {
  if (!id.startsWith('ext:')) { if (!ownNames().includes(id)) throw new Error(`There is no theme called ${id}`); return { ...read(path.join(OWN, `${id}.json`)), id }; }
  const t = scan('themes').find((o) => o.id === id);
  if (!t) throw new Error("That theme isn't on this computer any more");
  return { ...convert(readTheme(t.file, t.dir), t.light), id, name: t.name.toLowerCase() };
}

// File icons: which picture or letter goes with which file name.
function loadIcons(id, light) {
  const t = scan('iconThemes').find((o) => o.id === id);
  if (!t) return null;
  const j = read(t.file);
  const from = path.dirname(t.file);
  const url = (p) => { const f = inside(t.dir, path.relative(t.dir, path.resolve(from, p))); return f ? require('url').pathToFileURL(f).href : null; };
  const fonts = (j.fonts || []).map((f) => ({ id: f.id, url: f.src && f.src[0] && url(f.src[0].path), weight: f.weight, style: f.style, size: f.size })).filter((f) => f.url);
  const icons = {};
  for (const [name, d] of Object.entries(j.iconDefinitions || {})) {
    if (d.iconPath) { const u = url(d.iconPath); if (u) icons[name] = { url: u }; }
    else if (d.fontCharacter) icons[name] = { text: String.fromCodePoint(parseInt(d.fontCharacter.replace('\\', ''), 16) || 32), colour: d.fontColor, font: d.fontId || (fonts[0] && fonts[0].id), size: d.fontSize };
  }
  const maps = {};
  const more = (light && j.light) || {};
  for (const name of ['fileExtensions', 'fileNames', 'folderNames', 'folderNamesExpanded', 'languageIds']) {
    maps[name] = {};
    for (const [k, v] of [...Object.entries(j[name] || {}), ...Object.entries(more[name] || {})]) maps[name][k.toLowerCase()] = v;
  }
  for (const name of ['file', 'folder', 'folderExpanded']) maps[name] = more[name] || j[name];
  return { id, fonts, icons, noArrows: !!j.hidesExplorerArrows, ...maps };
}

// Pictures for pokemon.js, from the extension "VS Code Pokémon". null if you don't have it.
function pokemon() {
  const url = (f) => require('url').pathToFileURL(f).href;
  for (const place of PLACES()) {
    let dirs = [];
    try { dirs = fs.readdirSync(place).filter((d) => /^jakobhoeg\.vscode-pokemon-/.test(d)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })); } catch { continue; }
    for (const d of dirs) {
      const media = path.join(place, d, 'media');
      const list = [];
      try {
        for (const gen of fs.readdirSync(media).filter((g) => /^gen\d+$/.test(g)).sort()) for (const name of fs.readdirSync(path.join(media, gen))) {
          const dir = path.join(media, gen, name);
          const has = (k) => fs.existsSync(path.join(dir, `${k}_8fps.gif`));
          if (!/^[\w-]{1,40}$/.test(name) || !has('default_idle') || !has('default_walk')) continue;
          const left = has('default_walk_left');
          const file = fs.openSync(path.join(dir, 'default_idle_8fps.gif'), 'r');
          const head = Buffer.alloc(8);
          try { fs.readSync(file, head, 0, 8, 0); } finally { fs.closeSync(file); }
          list.push({ name, gen: `Generation ${gen.slice(3)}`, root: url(dir), left, shiny: has('shiny_idle') && has('shiny_walk') && (!left || has('shiny_walk_left')), pixels: head.readUInt16LE(6) > 32 ? 64 : 32 });
        }
      } catch { continue; }
      if (list.length) return { media: url(media), list };
    }
  }
  return null;
}

// Snippets: short words that turn into ready-made code. From your extensions, and the ones you wrote yourself.
function snippets() {
  const found = new Map(); // so the same one from Cursor and VS Code only shows once
  const take = (file, language, from) => {
    let all;
    try { all = read(file); } catch { return; }
    for (const [name, s] of Object.entries(all)) {
      if (!s || !s.prefix || !s.body) continue;
      const body = [].concat(s.body).join('\n');
      const languages = language ? [language] : typeof s.scope === 'string' && s.scope ? s.scope.split(',').map((l) => l.trim()) : ['*'];
      for (const prefix of [].concat(s.prefix)) for (const l of languages) {
        const key = `${l}\n${prefix}\n${body}`;
        if (!found.has(key)) found.set(key, { language: l, prefix: String(prefix), body, about: String([].concat(s.description || name).join(' ')), from });
      }
    }
  };
  for (const name of ['Cursor', 'Code']) {
    const dir = path.join(os.homedir(), '.config', name, 'User/snippets');
    let files = [];
    try { files = fs.readdirSync(dir); } catch { /* you haven't written any */ }
    for (const f of files) take(path.join(dir, f), f.endsWith('.json') ? f.slice(0, -5) : null, 'Your own');
  }
  for (const t of scan('snippets')) for (const language of t.languages) take(t.file, language, t.from);
  return [...found.values()];
}

// ---------- the shop: open-vsx.org ----------
const SHOP = process.env.BAJEN_TEST_SHOP || 'https://open-vsx.org';
const NAME = /^[\w-][\w.-]*$/;
async function get(url, max) {
  if (!url.startsWith(`${SHOP}/`)) throw new Error('That address isn\'t the shop\'s');
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(60000) }); } catch { throw new Error("Couldn't reach open-vsx.org"); }
  if (!res.ok) throw new Error(`open-vsx.org answered ${res.status}`);
  const parts = [];
  let size = 0;
  for await (const part of res.body) { size += part.length; if (size > max) throw new Error('That one is too big'); parts.push(part); }
  return Buffer.concat(parts);
}
async function search(words) {
  const ask = new URLSearchParams({ query: String(words).slice(0, 80), category: 'Themes', size: '30', sortBy: words ? 'relevance' : 'downloadCount', sortOrder: 'desc' });
  const { extensions = [] } = JSON.parse(await get(`${SHOP}/api/-/search?${ask}`, 5e6));
  return extensions.filter((e) => NAME.test(e.namespace) && NAME.test(e.name)).map((e) => ({ id: `${e.namespace}.${e.name}`, namespace: e.namespace, extension: e.name, name: e.displayName || e.name, about: e.description || '', count: e.downloadCount || 0 }));
}

// A .vsix is a zip file. This takes out the parts a theme needs, and leaves all code behind.
function unpack(zip) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("The file from the shop couldn't be read");
  const files = [];
  let at = zip.readUInt32LE(end + 16), total = 0;
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("The file from the shop couldn't be read");
    const [method, packed, size, nameLength, extra, comment, local] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extra + comment;
    if (!name.startsWith('extension/') || !/(\.(jsonc?|svg|png|woff2?|ttf|otf)|\/licen[sc]e[^/]*)$/i.test(name) || /\/node_modules\//.test(name)) continue;
    if ((total += size) > 1e8) throw new Error('That one is too big');
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(from, from + packed);
    files.push([name.slice(10), method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: size + 1 }) : data]);
  }
  return files;
}
async function install(namespace, extension) {
  if (!NAME.test(namespace) || !NAME.test(extension)) throw new Error('Unknown theme');
  const about = JSON.parse(await get(`${SHOP}/api/${namespace}/${extension}`, 5e6));
  if (!NAME.test(about.version) || !about.files) throw new Error('Unknown theme');
  const zip = await get(about.files.download, 6e7);
  if (about.files.sha256) {
    const sum = String(await get(about.files.sha256, 1000)).trim().slice(0, 64).toLowerCase();
    if (sum !== crypto.createHash('sha256').update(zip).digest('hex')) throw new Error("The file was damaged on the way. Try again");
  }
  const files = unpack(zip);
  fs.mkdirSync(downloads, { recursive: true });
  const fresh = fs.mkdtempSync(path.join(downloads, '.new-'));
  try {
    for (const [name, data] of files) {
      const file = inside(fresh, name);
      if (!file) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    }
    const dir = path.join(downloads, `${namespace}.${extension}-${about.version}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(fresh, dir);
  } catch (err) { fs.rmSync(fresh, { recursive: true, force: true }); throw err; }
  const mine = (kind) => list(kind).filter((t) => t.id.startsWith(`ext:${namespace}.${extension}/`)).map((t) => t.id);
  const got = { themes: mine('themes'), icons: mine('iconThemes') };
  if (!got.themes.length && !got.icons.length) throw new Error('There are no colours or file icons in that one');
  return got;
}

module.exports = { pokemon, snippets, list, known, load, loadIcons, search, install, setDownloads: (dir) => { downloads = dir; } };
