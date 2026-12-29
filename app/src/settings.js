// BAJEN: the settings page (Ctrl+, or the gear). It changes config.json for you; main.js checks and saves every value.

window.startSettings = function ({ config, changed, toast, openConfig, choose }) {
  const page = document.getElementById('settings');
  // [name in config.json, title, explanation, kind, extra]. "later" means it shows the next time BAJEN opens.
  const PARTS = [
    ['Text', [
      ['editorFontSize', 'Size of the code', 'In BAJEN IDE and Neovim mode', 'number'],
      ['fontSize', 'Size in the terminal', '', 'number'],
      ['editorFontFamily', 'Font for the code', 'The name of a font on this computer', 'text'],
      ['fontFamily', 'Font everywhere else', 'The terminal, the lists and the tabs', 'text', { later: true }],
    ]],
    ['Editor (BAJEN IDE)', [
      ['autoSave', 'Save by itself', 'A second after you stop typing', 'switch', { normal: true }],
      ['formatOnSave', 'Tidy up when you press Ctrl+S', 'With Prettier, and Ruff for Python', 'switch'],
      ['wordWrap', 'Wrap long lines', 'So you don\'t have to scroll sideways', 'switch'],
      ['minimap', 'Small map of the file', 'To the right of the code', 'switch'],
    ]],
    ['Git', [
      ['autoFetch', 'Check for news online', 'Every 3 minutes. It only looks, nothing in your files changes until you pull', 'switch', { normal: true }],
    ]],
    ['Look', [
      ['ideTheme', 'Theme in BAJEN IDE and Neovim mode', 'The ones from Cursor too, and more online', 'choose'],
      ['iconTheme', 'File icons', 'The ones from Cursor too, and more online', 'choose'],
      ['pokemonTheme', 'Background behind the Pokémon', 'At the bottom of the explorer', 'pick', { options: [['forest', 'Forest'], ['castle', 'Castle'], ['beach', 'Beach'], ['none', 'None']], normal: 'forest' }],
      ['pokemonSize', 'Size of the Pokémon', '', 'pick', { options: [['nano', 'Tiny'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], normal: 'medium' }],
      ['theme', 'Theme in the terminal', '', 'pick', { later: true, options: 'themes' }],
      ['animatedBackground', 'Moving background', 'The snow scene', 'switch', { later: true, normal: true }],
      ['subtitle', 'Words under the logo', '', 'text', { later: true }],
    ]],
    ['Terminal and start', [
      ['copyOnSelect', 'Copy what you select', 'In the terminal, without pressing anything', 'switch', { later: true }],
      ['split', 'Start with two terminals', '', 'pick', { later: true, options: [['off', 'No'], ['right', 'Side by side'], ['down', 'One above the other']] }],
      ['rememberSession', 'Open where I left off', 'Files, folders and panel sizes', 'switch', { later: true, normal: true }],
    ]],
  ];
  let before = null; // what had the focus
  let restart = false;

  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    into.appendChild(el);
    return el;
  }

  async function set(name, value, later) {
    if (config[name] === value) return true;
    const res = await window.bajen.setSetting(name, value);
    if (res.error) { toast(res.error); return false; }
    config[name] = value;
    if (later) { restart = true; page.querySelector('#settings-later').textContent = 'Close and open BAJEN to see the change'; }
    changed(name, value);
    return true;
  }

  async function draw() {
    const themes = (await window.bajen.themeNames()).map((n) => [n, n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')]);
    const named = (await Promise.all(['themes', 'icons'].map((kind) => window.bajen.themesList(kind)))).flat();
    page.innerHTML = '';
    const box = add(page, 'div');
    box.id = 'settings-box';
    const head = add(box, 'div');
    head.id = 'settings-head';
    add(head, 'h2', '', 'Settings').id = 'settings-title';
    const later = add(head, 'span', '', restart ? 'Close and open BAJEN to see the change' : '');
    later.id = 'settings-later';
    const x = add(head, 'button', 'act', '\uea76');
    x.id = 'settings-close';
    x.title = 'Close (Esc)';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', hide);
    const list = add(box, 'div');
    list.id = 'settings-list';
    for (const [title, rows] of PARTS) {
      add(list, 'h3', '', title);
      for (const [name, label, about, kind, extra = {}] of rows) {
        const row = add(list, 'div', 'setting');
        const text = add(row, 'label', 'setting-text');
        text.htmlFor = `set-${name}`;
        add(text, 'span', 'setting-name', label);
        if (about) add(text, 'span', 'setting-about', about);
        const now = config[name] ?? (kind === 'switch' ? !!extra.normal : name === 'editorFontSize' ? config.fontSize : name === 'editorFontFamily' ? config.fontFamily : name === 'ideTheme' ? config.theme : extra.normal ?? '');
        if (kind === 'switch') {
          const b = add(row, 'button', 'switch');
          b.id = `set-${name}`;
          b.setAttribute('role', 'switch');
          const show = (on) => { b.setAttribute('aria-checked', String(on)); b.dataset.word = on ? 'On' : 'Off'; };
          show(now);
          b.addEventListener('click', async () => { const on = b.getAttribute('aria-checked') !== 'true'; if (await set(name, on, extra.later)) show(on); });
        } else if (kind === 'choose') {
          const id = String(now);
          const word = (named.find((t) => t.id === id) || { name: "BAJEN's own" }).name;
          const b = add(row, 'button', 'name-input choose', word);
          b.id = `set-${name}`;
          b.addEventListener('click', () => { hide(); choose[name](); });
        } else if (kind === 'pick') {
          const pick = add(row, 'select', 'name-input');
          pick.id = `set-${name}`;
          for (const [value, words] of extra.options === 'themes' ? themes : extra.options) add(pick, 'option', '', words).value = value;
          pick.value = now;
          pick.addEventListener('change', async () => { if (!await set(name, pick.value, extra.later)) pick.value = config[name]; });
        } else {
          const input = add(row, 'input', `name-input ${kind}`);
          Object.assign(input, { id: `set-${name}`, type: kind, value: now, spellcheck: false, ...(kind === 'number' ? { min: 7, max: 40 } : {}) });
          input.addEventListener('change', async () => {
            const value = kind === 'number' ? Number(input.value) : input.value.trim();
            if (!await set(name, value, extra.later)) input.value = config[name] ?? now;
          });
        }
      }
    }
    const foot = add(box, 'div');
    foot.id = 'settings-foot';
    const open = add(foot, 'button', 'wide-button quiet', 'Open config.json');
    open.title = 'All settings as text, also the ones that aren\'t here';
    open.addEventListener('click', () => { hide(); openConfig(); });
  }

  async function show() {
    if (page.classList.contains('show')) { hide(); return; }
    before = document.activeElement;
    await draw();
    page.classList.add('show');
    page.querySelector('#settings-close').focus();
  }
  function hide() {
    if (document.activeElement && page.contains(document.activeElement)) document.activeElement.blur(); // saves a half-typed value
    page.classList.remove('show');
    if (before && before.isConnected) before.focus();
  }
  page.addEventListener('mousedown', (e) => { if (e.target === page) hide(); });
  page.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); hide(); return; }
    if (e.key !== 'Tab') return;
    const all = [...page.querySelectorAll('button, input, select')];
    const at = all.indexOf(document.activeElement);
    if ((e.shiftKey && at <= 0) || (!e.shiftKey && at === all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
  });
  return { show, hide, get showing() { return page.classList.contains('show'); } };
};
