// BAJEN: the small pictures next to file names. They come from an icon theme made for VS Code and Cursor (themes.js
// reads it), or are BAJEN's own if you haven't chosen one. paint() can be called again and again on the same element.

window.startIcons = function (own) {
  let set = null; // the icon theme, or null for BAJEN's own
  let turn = 0;
  // Icon themes also go by language. These are the ones that matter for the names people use.
  const BY_EXT = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascriptreact', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescriptreact', py: 'python', pyw: 'python', html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less',
    json: 'json', jsonc: 'jsonc', md: 'markdown', markdown: 'markdown', sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript', fish: 'shellscript', yml: 'yaml', yaml: 'yaml', toml: 'toml', lua: 'lua', sql: 'sql', xml: 'xml', svg: 'xml', c: 'c', h: 'c', cpp: 'cpp',
    hpp: 'cpp', go: 'go', rs: 'rust', java: 'java', r: 'r', pl: 'perl', ps1: 'powershell', bat: 'bat', ini: 'ini', conf: 'properties', env: 'dotenv', log: 'log', txt: 'plaintext', glsl: 'glsl', astro: 'astro', ipynb: 'jupyter', dockerfile: 'dockerfile', diff: 'diff',
  };
  const BY_NAME = { dockerfile: 'dockerfile', makefile: 'makefile', '.gitignore': 'ignore', '.dockerignore': 'ignore', '.prettierignore': 'ignore', '.env': 'dotenv', '.bashrc': 'shellscript', '.zshrc': 'shellscript', 'compose.yml': 'dockercompose', 'docker-compose.yml': 'dockercompose' };

  function find(name, isDir, open) {
    const low = name.toLowerCase();
    if (isDir) return (open && set.folderNamesExpanded[low]) || set.folderNames[low] || (open && set.folderExpanded) || set.folder;
    if (set.fileNames[low]) return set.fileNames[low];
    const parts = low.split('.');
    for (let i = 1; i < parts.length; i++) { const hit = set.fileExtensions[parts.slice(i).join('.')]; if (hit) return hit; } // "test.js" before "js"
    return set.languageIds[BY_NAME[low] || (parts.length > 1 && BY_EXT[parts[parts.length - 1]])] || set.file;
  }

  function paint(el, name, isDir = false, open = false) {
    el.fileIcon = [name, isDir, open];
    const icon = set && set.icons[find(name, isDir, open)];
    el.classList.toggle('icon-image', !!(icon && icon.url));
    el.style.backgroundImage = icon && icon.url ? `url("${icon.url}")` : '';
    el.style.fontFamily = el.style.fontSize = '';
    if (icon && icon.url) { el.textContent = ''; return el; }
    if (!icon) {
      const [glyph, tint] = set && isDir && !set.folder ? ['', ''] : own(name, isDir, open);
      el.textContent = glyph;
      el.style.color = tint;
      return el;
    }
    const font = set.fonts.find((f) => f.id === icon.font) || {};
    const size = icon.size || font.size || '100%';
    el.textContent = icon.text;
    el.style.color = icon.colour || '';
    el.style.fontFamily = `"${font.family}"`;
    el.style.fontSize = `${Math.min(18, size.endsWith('%') ? parseFloat(size) * 0.14 : parseFloat(size) || 14)}px`;
    return el;
  }
  const again = () => { for (const el of document.querySelectorAll('.ficon')) if (el.fileIcon) paint(el, ...el.fileIcon); };

  async function use(next) {
    const mine = ++turn;
    if (next) {
      await Promise.all(next.fonts.map(async (f, i) => {
        f.family = `icons-${mine}-${i}`;
        const face = new FontFace(f.family, `url("${f.url}")`, { weight: f.weight || 'normal', style: f.style || 'normal' });
        document.fonts.add(await face.load().catch(() => face));
      }));
    }
    if (mine !== turn) return;
    set = next;
    document.body.classList.toggle('no-arrows', !!(set && set.noArrows));
    again();
  }
  return { paint, use, again };
};
