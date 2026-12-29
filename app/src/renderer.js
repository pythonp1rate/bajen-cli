// BAJEN: what you see inside the window.
// A tab bar on top, one real terminal per tab in the middle (each with its own fish, so ls, cd,
// ssh and nvim all work), and a status bar at the bottom. The first tab shows the logo.

(async function () {
  const { config, theme: normalTheme, ideTheme, logo, ideLogo, testInput, testTabs, testSwitchTo, testIde, testAction } = await window.bajen.getSettings();

  // ---------- theme colours on the window ----------
  // The normal view and the IDE view each have their own theme ("theme" and "ideTheme" in config.json).
  // "theme" is the one showing now; toggleIde switches it.
  let theme = normalTheme;
  const root = document.documentElement.style;
  const hexRgb = (hex) => { const n = parseInt(hex.replace('#', '').slice(0, 6), 16); return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`; };
  root.setProperty('--code-font', `"${config.fontFamily}", monospace`);
  function applyTheme(next) {
    theme = next;
    root.setProperty('--sky-top', theme.window.skyTop);
    root.setProperty('--sky-bottom', theme.window.skyBottom);
    root.setProperty('--glass', theme.window.glass);
    root.setProperty('--glass-border', theme.window.glassBorder);
    root.setProperty('--accent', theme.accent || theme.terminal.cursor);
    root.setProperty('--text', theme.terminal.foreground);
    root.setProperty('--text-dim', theme.subtitleColor);
    root.setProperty('--base-rgb', hexRgb(theme.window.skyTop));
    document.getElementById('status-theme').textContent = theme.name;
    // The theme's 16 terminal colours become --t-red, --t-blue, ... so the whole IDE follows the theme.
    for (const [name, value] of Object.entries(theme.terminal)) root.setProperty(`--t-${name}`, value);
    const code = theme.code || {};
    for (const [name, plain] of [['added', 'green'], ['changed', 'blue'], ['removed', 'red']]) root.setProperty(`--${name}`, code[name] || theme.terminal[plain]);
  }
  applyTheme(normalTheme);

  // The moving background: the theme's live scene if it has one, else plain falling snow.
  const sceneRunning = theme.backdrop && config.animatedBackground !== false
    ? window.startScene(theme.backdrop)
    : false;
  if (!sceneRunning && theme.snow && theme.snow.enabled) window.startSnow(theme.snow);

  await document.fonts.ready;

  // ---------- the logo ----------
  document.getElementById('empty-logo').textContent = ideLogo.replace(/\s+$/, '');

  function colour(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`;
  }

  // Three looks for the logo, set by "style" under "logoColors" in config.json:
  //   "plain" (the default): exactly as in logos/logo.txt, in the normal text colour.
  //   "gradient": a smooth fade from left to right through the "gradient" colours.
  //   "stripes": the blocks (█) take turns through the "stripes" colours, in "rows", "columns" or "diagonal".
  // The thin shadow lines (╗ ║ ╚ …) get a darker version of the same colour, or the "shadow" colour for stripes.
  function mix(a, b, t) {
    const pa = parseInt(a.replace('#', ''), 16), pb = parseInt(b.replace('#', ''), 16);
    const ch = (sh) => Math.round(((pa >> sh) & 255) + (((pb >> sh) & 255) - ((pa >> sh) & 255)) * t);
    return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
  }
  function darker(hex, k) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = (sh) => Math.round(((n >> sh) & 255) * k);
    return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
  }
  function logoText() {
    const logoColours = config.logoColors || {};
    const style = logoColours.style || 'plain';
    const lines = logo.replace(/\s+$/, '').split('\n');
    const width = Math.max(...lines.map((l) => [...l].length));
    let blockAt, shadowAt;
    if (style === 'plain') {
      // Exactly like logos/logo.txt: one colour, the theme's "logoColor" or else the normal text colour.
      const plain = theme.logoColor ? colour(theme.logoColor) : '';
      blockAt = () => plain;
      shadowAt = () => plain;
    } else if (style === 'stripes') {
      const stripes = (logoColours.stripes || ['#ffffff', '#5a9e3a']).map(colour);
      const stripeWidth = logoColours.stripeWidth || 1;
      const direction = logoColours.direction || 'rows';
      const shadow = colour(logoColours.shadow || '#24502c');
      blockAt = (row, col) => {
        const step = direction === 'columns' ? Math.floor(col / 2)
          : direction === 'diagonal' ? Math.floor(col / 2 + row)
          : row;
        return stripes[Math.floor(step / stripeWidth) % stripes.length];
      };
      shadowAt = () => shadow;
    } else {
      const stops = logoColours.gradient || ['#ee8059', '#e87ba4', '#6da7ec'];
      const at = (col) => {
        const t = width <= 1 ? 0 : (col / (width - 1)) * (stops.length - 1);
        const i = Math.min(stops.length - 2, Math.floor(t));
        return mix(stops[i], stops[i + 1], t - i);
      };
      blockAt = (row, col) => colour(at(col));
      shadowAt = (row, col) => colour(darker(at(col), 0.55));
    }

    let text = '\r\n';
    for (const [row, line] of lines.entries()) {
      let out = '  ';
      let current = '';
      for (const [col, ch] of [...line].entries()) {
        const wanted = ch === ' ' ? current : ch === '█' ? blockAt(row, col) : shadowAt(row, col);
        if (wanted !== current) {
          out += wanted;
          current = wanted;
        }
        out += ch;
      }
      text += `${out}\x1b[0m\r\n`;
    }
    text += `\r\n  ${colour(theme.subtitleColor)}${config.subtitle} · ${theme.name}\x1b[0m\r\n\r\n`;
    return text;
  }

  // ---------- tabs and split panes ----------
  // Each tab holds one or more terminals ("panes"). Split a tab with Ctrl+Shift+D (side by side)
  // or Ctrl+Shift+S (one above the other); every pane runs its own fish.
  const tabsEl = document.getElementById('tabs');
  const terminalsEl = document.getElementById('terminals');
  const tabs = []; // { number, el, box, panes: [pane], pane: the pane you're typing in }
  let active = null;
  let nextNumber = 1;
  let nextPane = 1;
  let fontSize = config.fontSize;

  function makeTerminal(options = {}) {
    const term = new Terminal({
      fontFamily: `"${config.fontFamily}", monospace`,
      fontSize,
      lineHeight: config.lineHeight,
      allowTransparency: true,
      allowProposedApi: true,
      cursorBlink: true,
      cursorStyle: 'bar',
      // Draw block and line characters (█ ╗ ║ …) with the font itself rather than as joined-up shapes:
      // this is what gives the BAJEN logo its chunky blocks with a thin outline.
      customGlyphs: false,
      scrollback: 10000,
      theme: theme.terminal,
      ...options,
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    // Links open in your web browser (Firefox) with Ctrl+click, like in VS Code and Cursor.
    // A plain click does nothing, so you can still select text in a link.
    const openLink = (event, uri) => {
      if (event.ctrlKey && /^https?:\/\//i.test(uri)) window.bajen.openExternal(uri);
    };
    term.loadAddon(new WebLinksAddon.WebLinksAddon(openLink));
    // Programs like gh, glow and ls can also print "hidden" links (link text that points somewhere): same rule.
    term.options.linkHandler = { activate: openLink, allowNonHttpProtocols: false };
    term.loadAddon(new Unicode11Addon.Unicode11Addon());
    term.unicode.activeVersion = '11';
    return { term, fit };
  }

  // A new pane: its box goes into the page first (a terminal must be visible while it starts,
  // or it measures itself as zero size), then the terminal and its shell start inside it.
  function makePane(tab, placeIt, startFrom, { showLogo = false, logs = null } = {}) {
    const id = `term-${Date.now()}-${nextPane++}`;
    const { term, fit } = makeTerminal();
    const el = document.createElement('div');
    el.className = 'term';
    const pane = { id, term, fit, el, webgl: null, tab, logs }; // logs: { id, name } of a container, in a log tab
    placeIt(el);
    term.open(el);
    fit.fit();
    if (showLogo) term.write(logoText());

    term.onData((data) => window.bajen.input(id, data));
    if (config.copyOnSelect) {
      term.onSelectionChange(() => {
        const text = term.getSelection();
        if (text) window.bajen.copy(text);
      });
    }
    term.attachCustomKeyEventHandler((e) => handleKeys(e, pane));
    // Clicking a pane (or moving to it with Ctrl+Shift+arrows) makes it the one you type in.
    el.addEventListener('focusin', () => {
      if (tab.pane === pane) return;
      tab.pane = pane;
      markFocused(tab);
      refreshStatus();
    });
    window.bajen.start(id, term.cols, term.rows, startFrom, logs && logs.id);
    return pane;
  }

  // Works around a bug in xterm's WebGL drawing: dim and italic text on the normal see-through background
  // gets a solid black box behind it. xterm stores "dim" in the same number as the background colour, so it
  // thinks the text has a background of its own. Here those boxes are shrunk to nothing; real background
  // colours and inverse text are left alone. This uses xterm's private parts, so if an xterm update renames
  // them, the fix switches itself off (the boxes come back, nothing else breaks).
  // It also makes the line you're on in Neovim see-through: nvim-look.lua gives it the ACTIVE_LINE colour
  // (3.5% text colour over the sky colour), and here that is drawn as 3.5% text colour over the real scene.
  const ACTIVE_LINE = parseInt(mix(ideTheme.window.skyTop, ideTheme.terminal.foreground, 0.035).slice(1), 16);
  const ACTIVE_LINE_DRAWN = hexRgb(ideTheme.terminal.foreground).split(', ').map((v) => v / 255);
  function fixDimBoxes(webgl) {
    const holder = webgl._renderer && webgl._renderer._rectangleRenderer;
    const proto = holder && holder.value && Object.getPrototypeOf(holder.value);
    if (!proto || proto.dimBoxesFixed || typeof proto._updateRectangle !== 'function') return;
    const INVERSE = 0x4000000;
    const COLOUR_KIND = 0x3000000; // 0 = the default background
    const original = proto._updateRectangle;
    proto._updateRectangle = function (vertices, offset, fg, bg, ...rest) {
      original.call(this, vertices, offset, fg, bg, ...rest);
      if (!(fg & INVERSE) && !(bg & COLOUR_KIND)) {
        vertices.attributes[offset + 2] = 0; // width
        vertices.attributes[offset + 3] = 0; // height
      } else if (!(fg & INVERSE) && (bg & COLOUR_KIND) === COLOUR_KIND && (bg & 0xffffff) === ACTIVE_LINE) {
        vertices.attributes.set([...ACTIVE_LINE_DRAWN, 0.035], offset + 4); // red, green, blue, alpha
      }
    };
    proto.dimBoxesFixed = true;
  }

  // Only the tab you look at draws on the graphics card; the others rest.
  function drawFast(pane) {
    if (pane.webgl) return;
    try {
      pane.webgl = new WebglAddon.WebglAddon();
      pane.webgl.onContextLoss(() => { pane.webgl.dispose(); pane.webgl = null; });
      pane.term.loadAddon(pane.webgl);
      fixDimBoxes(pane.webgl);
    } catch {
      pane.webgl = null; // normal drawing still works
    }
  }
  function rest(pane) {
    if (pane.webgl) pane.webgl.dispose();
    pane.webgl = null;
  }

  // The pane you type in stays bright; the others dim a little so you can tell which one it is.
  function markFocused(tab) {
    const split = tab.panes.length > 1;
    tab.box.classList.toggle('is-split', split);
    for (const p of tab.panes) p.el.classList.toggle('focused', split && p === tab.pane);
  }

  function newTab({ showLogo = false, logs = null } = {}) {
    const number = nextNumber++;

    const box = document.createElement('div');
    box.className = 'pane';
    terminalsEl.appendChild(box);

    const el = document.createElement('div');
    el.className = 'tab';
    el.innerHTML = '<span class="icon">\uf120</span><span class="title"></span><button class="close" title="Close tab">×</button>';
    el.querySelector('.title').textContent = `Terminal ${number}`;
    el.addEventListener('mousedown', (e) => {
      if (e.button === 1) { e.preventDefault(); closeTab(tab); } // middle click closes
    });
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('close')) closeTab(tab);
      else activate(tab);
    });
    tabsEl.appendChild(el);

    // tab.id and tab.term always mean the pane you're typing in, so the status bar, the IDE
    // and the tab title follow whichever pane you clicked last.
    const tab = {
      number, el, box, panes: [], pane: null,
      get id() { return this.pane.id; },
      get term() { return this.pane.term; },
    };
    tabs.push(tab);

    for (const t of tabs) t.box.classList.remove('active');
    box.classList.add('active');
    const startFrom = active ? active.id : null; // a new tab opens in the same folder as the one you're in
    const pane = makePane(tab, (paneEl) => box.appendChild(paneEl), startFrom, { showLogo, logs });
    tab.panes.push(pane);
    tab.pane = pane;

    activate(tab);
    return tab;
  }

  // Split the pane you're in: "right" puts the new one beside it, "down" underneath it.
  // The new pane opens in the same folder.
  function splitPane(direction) {
    if (!active) return;
    const tab = active;
    const old = tab.pane;
    const across = direction !== 'down';
    if (across ? old.term.cols < 40 : old.term.rows < 10) {
      toast('Not enough room to split this pane');
      return;
    }
    const flow = across ? 'row' : 'column';
    const place = (paneEl) => {
      const parent = old.el.parentElement;
      let group = parent;
      if (!(parent.classList.contains('split') && parent.dataset.flow === flow)) {
        group = document.createElement('div');
        group.className = `split ${flow}`;
        group.dataset.flow = flow;
        parent.replaceChild(group, old.el);
        group.appendChild(old.el);
      }
      group.insertBefore(paneEl, old.el.nextSibling);
      fitTab(tab); // the old pane is smaller now
    };
    const pane = makePane(tab, place, old.id);
    tab.panes.splice(tab.panes.indexOf(old) + 1, 0, pane);
    tab.pane = pane;
    drawFast(pane);
    markFocused(tab);
    fitTab(tab);
    for (const p of tab.panes) p.term.refresh(0, p.term.rows - 1);
    pane.term.focus();
    refreshStatus();
  }

  // Close one pane. The last pane closes the whole tab.
  function closePane(pane) {
    const tab = pane.tab;
    if (!tab.panes.includes(pane)) return;
    if (tab.panes.length === 1) { closeTab(tab); return; }
    window.bajen.close(pane.id);
    rest(pane);
    pane.term.dispose();
    const group = pane.el.parentElement;
    pane.el.remove();
    // A group left with one pane isn't a split any more: put that pane back in its place.
    if (group.classList.contains('split') && group.children.length === 1) {
      group.parentElement.replaceChild(group.firstElementChild, group);
    }
    const index = tab.panes.indexOf(pane);
    tab.panes.splice(index, 1);
    if (tab.pane === pane) tab.pane = tab.panes[Math.max(0, index - 1)];
    markFocused(tab);
    if (tab === active) {
      fitTab(tab);
      tab.pane.term.focus();
    }
    refreshStatus();
  }

  // Ctrl+Shift+arrow: move to the pane on that side.
  function moveFocus(dx, dy) {
    const tab = active;
    if (!tab || tab.panes.length < 2) return;
    const r = tab.pane.el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestDistance = Infinity;
    for (const p of tab.panes) {
      if (p === tab.pane) continue;
      const q = p.el.getBoundingClientRect();
      const ox = q.left + q.width / 2 - cx, oy = q.top + q.height / 2 - cy;
      if (dx && (Math.sign(ox) !== dx || q.bottom <= r.top || q.top >= r.bottom)) continue;
      if (dy && (Math.sign(oy) !== dy || q.right <= r.left || q.left >= r.right)) continue;
      const distance = Math.abs(ox) + Math.abs(oy);
      if (distance < bestDistance) { best = p; bestDistance = distance; }
    }
    if (best) best.term.focus();
  }

  function activate(tab) {
    if (active === tab) {
      tab.term.focus();
      return;
    }
    if (active) for (const p of active.panes) rest(p);
    for (const t of tabs) {
      t.el.classList.toggle('active', t === tab);
      t.box.classList.toggle('active', t === tab);
    }
    active = tab;
    for (const p of tab.panes) drawFast(p);
    fitActive();
    for (const p of tab.panes) p.term.refresh(0, p.term.rows - 1);
    tab.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    tab.term.focus();
    refreshStatus();
  }

  function closeTab(tab) {
    const index = tabs.indexOf(tab);
    if (index === -1) return;
    for (const p of tab.panes) {
      window.bajen.close(p.id);
      rest(p);
      p.term.dispose();
    }
    tab.panes = [];
    tab.el.remove();
    tab.box.remove();
    tabs.splice(index, 1);
    if (tabs.length === 0) {
      window.bajen.closeWindow();
      return;
    }
    if (active === tab) {
      active = null;
      activate(tabs[Math.min(index, tabs.length - 1)]);
    } else {
      refreshStatus();
    }
  }

  function step(by) {
    if (!active || tabs.length < 2) return;
    const index = (tabs.indexOf(active) + by + tabs.length) % tabs.length;
    activate(tabs[index]);
  }

  function fitTab(tab) {
    for (const p of tab.panes) {
      p.fit.fit();
      window.bajen.resize(p.id, p.term.cols, p.term.rows);
    }
  }
  function fitActive() {
    if (active) fitTab(active);
  }
  new ResizeObserver(fitActive).observe(terminalsEl);

  const findPane = (id) => {
    for (const t of tabs) for (const p of t.panes) if (p.id === id) return p;
    return null;
  };
  window.bajen.onData((id, data) => {
    if (editor && editor.owns(id)) { editor.write(data); return; }
    const pane = findPane(id);
    if (pane) pane.term.write(data);
  });
  // When you type "exit" (or the shell ends), its pane closes (and the tab, if it was the last pane).
  window.bajen.onExit((id) => {
    if (editor && editor.stopped(id)) return;
    const pane = findPane(id);
    if (pane) closePane(pane);
  });

  document.getElementById('new-tab').addEventListener('click', () => newTab());
  // The split button: a click splits side by side, Shift+click one above the other.
  document.getElementById('split-pane').addEventListener('click', (e) => splitPane(e.shiftKey ? 'down' : 'right'));
  document.getElementById('tabbar').addEventListener('dblclick', (e) => {
    if (e.target.id === 'tabbar' || e.target.id === 'tabs') newTab(); // double-click empty space
  });

  // ---------- status bar and tab titles ----------
  const SHELLS = ['fish', 'bash', 'zsh', 'sh'];
  function prettyFolder(folder, home) {
    if (!folder) return '~';
    return folder === home ? '~' : folder.startsWith(home + '/') ? '~' + folder.slice(home.length) : folder;
  }
  function shortFolder(folder, home) {
    const pretty = prettyFolder(folder, home);
    return pretty === '~' ? '~' : pretty.split('/').pop();
  }

  async function refreshStatus() {
    document.getElementById('status-tabs').textContent = !active ? ''
      : `tab ${tabs.indexOf(active) + 1} of ${tabs.length}`
        + (active.panes.length > 1 ? ` · pane ${active.panes.indexOf(active.pane) + 1} of ${active.panes.length}` : '');
    for (const tab of tabs) {
      const info = await window.bajen.info(tab.id);
      if (!info) continue;
      const name = info.program ? info.program.split('/').pop() : '';
      const program = name && !SHELLS.includes(name) ? name : null;
      const folder = shortFolder(info.folder, info.home);
      tab.el.querySelector('.title').textContent = tab.pane.logs ? `logs · ${tab.pane.logs.name}` : program ? `${program} · ${folder}` : folder;
      if (tab === active) {
        document.getElementById('status-folder').textContent = prettyFolder(info.folder, info.home);
        document.getElementById('status-branch').textContent = info.branch || 'no git';
        document.getElementById('status-program').textContent = name;
        document.getElementById('ed-branch').textContent = info.branch || '';
      }
    }
  }
  setInterval(refreshStatus, 1000);

  // ---------- keys ----------
  function setFontSize(size) {
    fontSize = Math.max(7, Math.min(40, size));
    for (const t of tabs) t.term.options.fontSize = fontSize;
    if (editor) editor.setFontSize(fontSize);
    fitActive();
  }

  // Copy and paste belong to the terminal itself.
  function handleKeys(e, tab) {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    const key = e.key.toLowerCase();
    if (key === 'c') {
      const text = tab.term.getSelection();
      if (text) window.bajen.copy(text);
      return false;
    }
    if (key === 'v') {
      window.bajen.paste().then((text) => tab.term.paste(text));
      return false;
    }
    return true;
  }

  // BAJEN's own shortcuts work wherever you are (terminal, editor or sidebar).
  // They're caught here first, so neither the shell nor the editor sees them.
  function appShortcut(e) {
    if (!e.ctrlKey || e.altKey || e.metaKey) return null;
    const key = e.key.toLowerCase();
    if (e.shiftKey) {
      if (key === 't') return () => newTab();
      if (key === 'w') return () => active && closePane(active.pane); // the pane you're in (the tab, if it's the only one)
      if (key === 'd') return () => splitPane('right');
      if (key === 's') return () => splitPane('down');
      // Ctrl+Shift+arrows move between panes, but only when the tab is split (otherwise the shell gets them).
      const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (arrows[key] && active && active.panes.length > 1) return () => moveFocus(...arrows[key]);
      if (key === 'n') return () => window.bajen.newWindow();
      if (key === 'e') return () => toggleIde();
      if (key === 'g') return () => showSide(gitShowing() ? 'files' : 'git');
      if (key === 'b') return () => document.body.classList.contains('ide') && toggleSidebar();
      if (key === 'j') return () => document.body.classList.contains('ide') && togglePanel();
      // In a Markdown file, Ctrl+Shift+V flips between the text and the preview (like Cursor).
      // Anywhere else it stays "paste" for the terminal.
      if (key === 'v' && inEditorArea() && currentFile() && currentFile().kind === 'text' && isMarkdown(currentFile().path)) {
        return () => setView(currentFile().view === 'code' ? 'preview' : 'code');
      }
      if (key === 'tab') return () => step(-1);
      return null;
    }
    if (key === 'tab') return () => step(1);
    // Neovim gets its own Ctrl+J while you're in it (Ctrl+Shift+J works everywhere).
    if (key === 'j' && document.body.classList.contains('ide') && !(editor && editor.hasFocus())) return () => togglePanel();
    if (key === 'pagedown') return () => step(1);
    if (key === 'pageup') return () => step(-1);
    if (/^[1-9]$/.test(key)) return () => { const t = tabs[Number(key) - 1]; if (t) activate(t); };
    if (key === '=' || key === '+') return () => setFontSize(fontSize + 1);
    if (key === '-') return () => setFontSize(fontSize - 1);
    if (key === '0') return () => setFontSize(config.fontSize);
    if (key === '`' || e.code === 'Backquote') return () => document.body.classList.contains('ide') && swapFocus();
    return null;
  }
  window.addEventListener('keydown', (e) => {
    const run = appShortcut(e);
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  }, true);

  // ---------- IDE mode: file sidebar, editor and the terminal as a panel underneath ----------
  let editor = null;
  const openFiles = []; // { path, el }
  let ideRoot = null;
  const treeEl = document.getElementById('tree');
  const expanded = new Set();
  let selectedNode = null;

  function toast(text) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  // File icons, tinted with the theme's own colours.
  const P = (name) => theme.terminal[name] || theme.terminal.foreground;
  const ICONS = {
    js: ['\ue74e', 'yellow'], mjs: ['\ue74e', 'yellow'], cjs: ['\ue74e', 'yellow'], jsx: ['\ue7ba', 'blue'],
    ts: ['\ue628', 'blue'], tsx: ['\ue7ba', 'blue'], py: ['\ue73c', 'yellow'], json: ['\ue60b', 'yellow'],
    md: ['\ue73e', 'white'], lua: ['\ue620', 'blue'], sh: ['\uf489', 'green'], fish: ['\uf489', 'green'],
    bash: ['\uf489', 'green'], zsh: ['\uf489', 'green'], css: ['\ue749', 'blue'], html: ['\ue736', 'red'],
    png: ['\uf1c5', 'magenta'], jpg: ['\uf1c5', 'magenta'], jpeg: ['\uf1c5', 'magenta'], gif: ['\uf1c5', 'magenta'],
    webp: ['\uf1c5', 'magenta'], bmp: ['\uf1c5', 'magenta'], ico: ['\uf1c5', 'magenta'], avif: ['\uf1c5', 'magenta'],
    svg: ['\uf1c5', 'yellow'], toml: ['\ue615', 'brightBlack'], yml: ['\ue615', 'brightBlack'], yaml: ['\ue615', 'brightBlack'],
    conf: ['\ue615', 'brightBlack'], txt: ['\uf15c', 'white'], rs: ['\ue7a8', 'red'], go: ['\ue626', 'cyan'],
    lock: ['\uf023', 'brightBlack'],
  };
  function iconFor(name, isDir, open) {
    if (isDir) return [open ? '\uf07c' : '\uf07b', P('brightBlue')];
    if (name === '.gitignore') return ['\ue702', P('red')];
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    const [glyph, colour] = ICONS[ext] || ['\uf15b', 'brightBlack'];
    return [glyph, P(colour)];
  }

  async function renderFolder(dir, depth, into) {
    const { entries, error } = await window.bajen.listFolder(dir);
    if (error) {
      const msg = document.createElement('div');
      msg.className = 'node';
      msg.style.paddingLeft = `${8 + depth * 14}px`;
      msg.textContent = "can't open this folder";
      into.appendChild(msg);
      return;
    }
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'node' + (entry.hidden ? ' hidden-file' : '') + (expanded.has(entry.path) ? ' open' : '');
      row.style.paddingLeft = `${6 + depth * 14}px`;
      const [glyph, tint] = iconFor(entry.name, entry.dir, expanded.has(entry.path));
      row.innerHTML = `<span class="chev">${entry.dir ? '\u203a' : ''}</span><span class="ficon"></span><span class="fname"></span>`;
      row.querySelector('.ficon').textContent = glyph;
      row.querySelector('.ficon').style.color = tint;
      row.querySelector('.fname').textContent = entry.name;
      row.title = entry.path;
      into.appendChild(row);

      const children = document.createElement('div');
      into.appendChild(children);
      const node = { entry, depth, row, children };
      row.bajenNode = node;
      if (entry.path === selectedPath) select(node);
      if (entry.dir && expanded.has(entry.path)) await renderFolder(entry.path, depth + 1, children);

      row.addEventListener('click', async () => {
        select(node);
        if (entry.dir) await toggleFolder(node);
        else openFile(entry.path);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        select(node);
        showMenu(e.clientX, e.clientY, node);
      });
    }
  }

  let selectedPath = null;
  function select(node) {
    if (selectedNode) selectedNode.classList.remove('selected');
    selectedNode = node ? node.row : null;
    selectedPath = node ? node.entry.path : null;
    if (node) node.row.classList.add('selected');
  }

  async function toggleFolder(node, forceOpen) {
    const { entry, row, children, depth } = node;
    const open = forceOpen !== undefined ? forceOpen : !expanded.has(entry.path);
    if (open === expanded.has(entry.path)) return;
    if (open) {
      expanded.add(entry.path);
      row.classList.add('open');
      await renderFolder(entry.path, depth + 1, children);
    } else {
      expanded.delete(entry.path);
      children.innerHTML = '';
      row.classList.remove('open');
    }
    row.querySelector('.ficon').textContent = iconFor(entry.name, true, open)[0];
  }

  async function loadTree() {
    if (!ideRoot) return;
    const home = (await window.bajen.info(active.id))?.home || '';
    document.getElementById('side-root').textContent = ideRoot === home ? '~' : ideRoot.split('/').pop();
    document.getElementById('side-root').title = ideRoot;
    const scroll = treeEl.scrollTop;
    treeEl.innerHTML = '';
    selectedNode = null;
    await renderFolder(ideRoot, 0, treeEl);
    treeEl.scrollTop = scroll;
  }
  document.getElementById('side-refresh').addEventListener('click', loadTree);

  // ---------- new file, new folder, rename ----------

  // A small text box in the explorer, like Cursor's. Enter confirms, Esc (or clicking away) cancels.
  function askName({ into, before, depth, isDir, value = '', selectStem = false }) {
    return new Promise((resolve) => {
      const row = document.createElement('div');
      row.className = 'node naming';
      row.style.paddingLeft = `${6 + depth * 14}px`;
      const [glyph, tint] = iconFor(value || (isDir ? 'folder' : 'file'), isDir, false);
      row.innerHTML = '<span class="chev"></span><span class="ficon"></span><input class="name-input" spellcheck="false">';
      row.querySelector('.ficon').textContent = glyph;
      row.querySelector('.ficon').style.color = tint;
      const input = row.querySelector('input');
      input.value = value;
      into.insertBefore(row, before || into.firstChild);
      input.focus();
      if (selectStem && value.includes('.') && !value.startsWith('.')) input.setSelectionRange(0, value.lastIndexOf('.'));
      else input.select();

      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        row.remove();
        resolve(result);
      };
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(input.value.trim());
        if (e.key === 'Escape') finish(null);
      });
      input.addEventListener('blur', () => finish(null));
    });
  }

  function badName(name) {
    if (!name) return 'The name is empty.';
    if (name.includes('/')) return "A name can't contain /.";
    if (name === '.' || name === '..') return "That name isn't allowed.";
    return null;
  }

  // Where a new file or folder goes: inside the selected folder, next to the selected file, or at the top.
  async function newItem(isDir) {
    if (!ideRoot) return;
    let parentDir = ideRoot;
    let into = treeEl;
    let depth = 0;
    const node = selectedNode && selectedNode.bajenNode;
    if (node && node.entry.dir) {
      await toggleFolder(node, true);
      parentDir = node.entry.path;
      into = node.children;
      depth = node.depth + 1;
    } else if (node) {
      parentDir = node.entry.path.slice(0, node.entry.path.lastIndexOf('/'));
      into = node.row.parentElement;
      depth = node.depth;
    }
    const name = await askName({ into, depth, isDir });
    if (name === null) return;
    const problem = badName(name);
    if (problem) { toast(problem); return; }
    const target = `${parentDir}/${name}`;
    const res = await window.bajen.create(target, isDir);
    if (res.error) { toast(res.error); return; }
    selectedPath = target;
    await loadTree();
    toast(`Made ${name}`);
    if (!isDir) openFile(target);
  }

  async function renameItem(node) {
    if (!node) return;
    const { entry, row, depth } = node;
    row.style.display = 'none';
    const name = await askName({ into: row.parentElement, before: row, depth, isDir: entry.dir, value: entry.name, selectStem: !entry.dir });
    row.style.display = '';
    if (name === null || name === entry.name) return;
    const problem = badName(name);
    if (problem) { toast(problem); return; }
    const from = entry.path;
    const to = `${from.slice(0, from.lastIndexOf('/'))}/${name}`;
    const res = await window.bajen.rename(from, to);
    if (res.error) { toast(res.error); return; }

    // Open files (and files inside a renamed folder) follow along to their new name.
    if (editor) editor.renamePath(from, to);
    for (const f of openFiles) {
      if (f.path === from || f.path.startsWith(from + '/')) {
        f.path = to + f.path.slice(from.length);
        const fname = f.path.split('/').pop();
        f.el.title = f.path;
        f.el.querySelector('.ename').textContent = fname;
        const [glyph, tint] = iconFor(fname, false);
        f.el.querySelector('.ficon').textContent = glyph;
        f.el.querySelector('.ficon').style.color = tint;
      }
    }
    if (shownPath && (shownPath === from || shownPath.startsWith(from + '/'))) shownPath = to + shownPath.slice(from.length);
    if (shownPath) showFileTab(shownPath);
    for (const p of [...expanded]) {
      if (p === from || p.startsWith(from + '/')) {
        expanded.delete(p);
        expanded.add(to + p.slice(from.length));
      }
    }
    selectedPath = to;
    await loadTree();
    toast(`Renamed to ${name}`);
  }

  // ---------- the side panel: Files, Git or Docker ----------
  const gitShowing = () => document.body.classList.contains('ide') && !document.body.classList.contains('no-sidebar')
    && document.body.classList.contains('side-git');

  // A file's changes open in a tab of their own next to your files.
  function openDiff(what) {
    const path = `changes:${what.repo}:${what.hash || (what.staged ? 'staged' : 'now')}:${what.file}`;
    let f = openFiles.find((o) => o.path === path);
    if (!f) {
      f = { path, kind: 'diff', view: 'diff', what };
      makeFileTab(path, f);
      const name = what.file.split('/').pop();
      f.el.querySelector('.ename').textContent = `${name} ${what.hash ? `(${what.hash.slice(0, 7)})` : '(changes)'}`;
      f.el.querySelector('.eclose').title = 'Close';
      f.el.title = `Changes in ${what.file}`;
    }
    f.what = what;
    showFileTab(path);
    f.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    diffEl.focus();
  }
  const diffEl = document.getElementById('diff-view');
  let diffShown = null; // the text on screen, so an update doesn't redraw for nothing
  async function loadDiff(f) {
    const { what } = f;
    document.getElementById('diff-title').textContent = what.file;
    document.getElementById('diff-about').textContent = what.hash ? `in commit ${what.hash.slice(0, 7)}` : what.staged ? 'ready to commit (staged)' : 'since the last commit';
    document.getElementById('diff-open').style.display = !what.hash && what.letter === 'D' ? 'none' : '';
    const body = document.getElementById('diff-body');
    if (diffShown && diffShown.path !== f.path) { body.innerHTML = ''; diffShown = null; }
    const res = await window.bajen.gitDiff(what.repo, what);
    if (currentFile() !== f) return;
    const text = res.error ? '' : res.text;
    if (res.error) toast(res.error);
    if (diffShown && diffShown.path === f.path && diffShown.text === text) return;
    const same = diffShown && diffShown.path === f.path;
    diffShown = { path: f.path, text };
    window.renderDiff(body, text);
    if (!same) diffEl.scrollTop = 0;
  }
  document.getElementById('diff-open').addEventListener('click', () => {
    const f = currentFile();
    if (f && f.kind === 'diff') openFile(`${f.what.repo}/${f.what.file}`);
  });

  const gitView = window.startGitView({
    iconFor,
    showDiff: openDiff,
    onChanged: () => { const f = currentFile(); if (f && f.kind === 'diff' && !f.what.hash) loadDiff(f); },
    folders: async () => [ideRoot, (await window.bajen.info(active.id))?.home],
  });

  // A container's logs open in a terminal tab of their own, and keep following along.
  function showLogs(logs) {
    const old = tabs.find((t) => t.panes.length === 1 && t.pane.logs && t.pane.logs.id === logs.id);
    if (document.body.classList.contains('no-panel')) togglePanel();
    newTab({ logs });
    if (old) closeTab(old);
  }
  const dockerView = window.startDockerView({ toast, showLogs });

  async function showSide(side) {
    if (!document.body.classList.contains('ide')) await toggleIde(true);
    if (document.body.classList.contains('no-sidebar')) toggleSidebar();
    document.body.classList.toggle('side-git', side === 'git');
    document.body.classList.toggle('side-docker', side === 'docker');
    for (const b of document.querySelectorAll('#side-switch button')) b.classList.toggle('on', b.dataset.side === side);
    if (side === 'docker') dockerView.show(); else dockerView.hide();
    if (side !== 'git') { gitView.hide(); return; }
    // The project of the file you're looking at, else of the explorer's folder, else of the terminal's folder.
    const f = currentFile();
    await gitView.show([f && f.kind !== 'diff' ? f.path : null, ideRoot, active && await window.bajen.folder(active.id)]);
  }
  for (const b of document.querySelectorAll('#side-switch button')) b.addEventListener('click', () => showSide(b.dataset.side));

  // Right-click menu.
  const menuEl = document.createElement('div');
  menuEl.id = 'context-menu';
  document.body.appendChild(menuEl);
  function showMenu(x, y, node) {
    const items = [
      ['New File', () => newItem(false)],
      ['New Folder', () => newItem(true)],
    ];
    if (node) {
      items.push(null);
      items.push(['Rename', () => renameItem(node), 'F2']);
      items.push(['Copy Path', () => { window.bajen.copy(node.entry.path); toast('Path copied'); }]);
    }
    menuEl.innerHTML = '';
    for (const item of items) {
      if (!item) { menuEl.appendChild(Object.assign(document.createElement('div'), { className: 'menu-line' })); continue; }
      const [label, run, hint] = item;
      const el = document.createElement('div');
      el.className = 'menu-item';
      el.innerHTML = '<span></span><span class="hint"></span>';
      el.firstChild.textContent = label;
      el.lastChild.textContent = hint || '';
      el.addEventListener('mousedown', (e) => { e.preventDefault(); hideMenu(); run(); });
      menuEl.appendChild(el);
    }
    menuEl.style.left = `${Math.min(x, window.innerWidth - 190)}px`;
    menuEl.style.top = `${Math.min(y, window.innerHeight - 160)}px`;
    menuEl.classList.add('show');
  }
  function hideMenu() { menuEl.classList.remove('show'); }
  window.addEventListener('mousedown', (e) => { if (!menuEl.contains(e.target)) hideMenu(); });
  window.addEventListener('blur', hideMenu);
  treeEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    select(null);
    showMenu(e.clientX, e.clientY, null);
  });

  document.getElementById('side-new-file').addEventListener('click', () => newItem(false));
  document.getElementById('side-new-folder').addEventListener('click', () => newItem(true));

  // F2 renames the selected item, Enter on a selected folder opens it, like Cursor.
  treeEl.tabIndex = 0;
  treeEl.addEventListener('keydown', (e) => {
    if (e.target !== treeEl) return;
    const node = selectedNode && selectedNode.bajenNode;
    if (e.key === 'F2' && node) { e.preventDefault(); renameItem(node); }
  });

  function setMode(name) {
    document.getElementById('mode-name').textContent = name;
    const colour = name === 'NORMAL' ? 'var(--text-dim)' : name === 'INSERT' ? 'var(--accent)' : name === 'REPLACE' ? 'var(--t-red)' : 'var(--t-magenta)';
    document.getElementById('editor-status').style.setProperty('--mode-colour', colour);
  }

  const LANGUAGE_NAMES = { javascript: 'JavaScript', javascriptreact: 'JavaScript', typescript: 'TypeScript', typescriptreact: 'TypeScript',
    python: 'Python', json: 'JSON', jsonc: 'JSON', css: 'CSS', html: 'HTML', markdown: 'Markdown', lua: 'Lua', sh: 'Shell', fish: 'Fish',
    toml: 'TOML', yaml: 'YAML', rust: 'Rust', go: 'Go', sql: 'SQL' };

  // The editor is your own Neovim, running in a terminal inside #editor. nvim-bridge.lua (inside Neovim)
  // reports which files are open, the mode and the cursor; BAJEN's file tabs and status line follow that.
  // It starts when you open the first file, and again after you quit it (:q).
  const MODES = { i: 'INSERT', R: 'REPLACE', v: 'VISUAL', V: 'V-LINE', '\x16': 'V-BLOCK', s: 'SELECT', S: 'S-LINE', '\x13': 'S-BLOCK', c: 'COMMAND', t: 'TERMINAL', r: 'PROMPT', '!': 'SHELL' };
  function createEditor() {
    const parent = document.getElementById('editor');
    let pane = null;       // { id, term, fit, el, webgl }
    let current = null;    // the file Neovim shows
    let modified = new Set();
    let text = { path: null, text: '' }; // the Markdown file being edited, for the preview
    let last = null;       // Neovim's last report
    let seq = 0;           // number of the last thing we asked Neovim to do

    function ask(type, more) {
      if (!pane) return;
      const message = { type, seq: ++seq, ...more };
      if (pane.waiting) pane.waiting.push(message); // still starting
      else window.bajen.nvimSend(pane.id, message);
    }

    function fit() {
      if (!pane || !parent.clientWidth || !parent.clientHeight) return; // hidden right now
      pane.fit.fit();
      window.bajen.resize(pane.id, pane.term.cols, pane.term.rows);
    }
    new ResizeObserver(fit).observe(parent);

    async function start(file) {
      wrapEl.classList.remove('view-image', 'view-preview', 'view-diff'); // a terminal must be visible while it starts
      const { term, fit: fitAddon } = makeTerminal({
        lineHeight: config.lineHeight * 1.05, // a little more air between lines of code
        theme: { ...ideTheme.terminal, cursor: mix(ideTheme.window.skyTop, ideTheme.terminal.foreground, 0.55) }, // a soft cursor
      });
      const el = document.createElement('div');
      el.className = 'nvim-term';
      parent.appendChild(el);
      const mine = pane = { id: `nvim-${Date.now()}`, term, fit: fitAddon, el, webgl: null, waiting: [] };
      seq = 0;
      term.open(el);
      fitAddon.fit();
      drawFast(mine);
      term.onData((data) => window.bajen.input(mine.id, data));
      term.attachCustomKeyEventHandler((e) => handleKeys(e, mine));
      const res = await window.bajen.nvimStart(mine.id, term.cols, term.rows, ideRoot, file);
      if (res.error) { toast(res.error); stopped(mine.id); return; }
      for (const message of mine.waiting) window.bajen.nvimSend(mine.id, message);
      mine.waiting = null;
      fit();
    }

    function open(file) {
      current = file;
      if (pane) ask('open', { path: file });
      else start(file);
      if (pane) pane.term.focus();
    }

    function onMessage(id, m) {
      if (!pane || id !== pane.id) return;
      if (m.type === 'error') { toast(m.text); return; }
      if (m.type === 'text') {
        text = m;
        if (m.path === shownPath) schedulePreview();
        return;
      }
      if (m.seq < seq) return; // from before the last thing we asked: already out of date
      last = m;
      const files = Array.isArray(m.files) ? m.files : [];
      modified = new Set(files.filter((f) => f.modified).map((f) => f.path));
      const moved = m.current && m.current !== current;
      if (m.current) current = m.current;
      if (!files.some((f) => f.path === current)) current = null;
      syncTabs(files.map((f) => f.path), moved);
      showState();
    }

    // The status line: mode, cursor, indent and language.
    function showState() {
      const f = currentFile();
      if (!last || !f || f.kind !== 'text') return;
      setMode(MODES[last.mode[0]] || 'NORMAL');
      document.getElementById('ed-position').textContent = `Ln ${last.line}, Col ${last.col}`;
      document.getElementById('ed-indent').textContent = `${last.tabs ? 'Tab size' : 'Spaces'}: ${last.indent}`;
      document.getElementById('ed-language').textContent = LANGUAGE_NAMES[last.language] || (last.language || 'Plain Text');
    }

    // Neovim ended (:q, or it couldn't start).
    function stopped(id) {
      if (!pane || pane.id !== id) return false;
      rest(pane);
      pane.term.dispose();
      pane.el.remove();
      pane = null; current = null; last = null; modified = new Set();
      syncTabs([], false);
      return true;
    }

    window.bajen.onNvim(onMessage);
    return {
      open, stopped, showState,
      owns: (id) => !!pane && pane.id === id,
      write: (data) => pane.term.write(data),
      close: (file) => { modified.delete(file); if (current === file) current = null; ask('close', { path: file }); },
      isModified: (file) => modified.has(file),
      renamePath: (from, to) => {
        const move = (p) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p);
        if (current) current = move(current);
        modified = new Set([...modified].map(move));
        if (text.path) text.path = move(text.path);
        ask('rename', { from, to });
      },
      cd: (folder) => ask('cd', { path: folder }),
      text: (file) => (text.path === file ? text.text : ''),
      setFontSize: (px) => { if (pane) { pane.term.options.fontSize = px; fit(); } },
      focus: () => pane && pane.term.focus(),
      hasFocus: () => parent.contains(document.activeElement),
      get current() { return current; },
    };
  }

  function ensureEditor() {
    if (!editor) editor = createEditor();
    return editor;
  }

  // Make the file tabs match the files open in Neovim (you can open and close files from there too).
  function syncTabs(paths, moved) {
    for (const f of [...openFiles]) {
      if (f.kind !== 'text' || paths.includes(f.path)) continue;
      f.el.remove();
      openFiles.splice(openFiles.indexOf(f), 1);
    }
    for (const p of paths) {
      if (!openFiles.some((f) => f.path === p)) makeFileTab(p, { path: p, kind: 'text', view: 'code' });
    }
    for (const f of openFiles) f.el.classList.toggle('modified', f.kind === 'text' && editor.isModified(f.path));
    const gone = shownPath && !currentFile();
    if (editor.current && (moved || gone || !shownPath)) {
      showFileTab(editor.current);
      currentFile().el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (gone) {
      if (openFiles.length) openFile(openFiles[openFiles.length - 1].path);
      else nothingOpen();
    } else if (shownPath) {
      document.getElementById('ed-modified').textContent = editor.isModified(shownPath) ? ' [+]' : '';
    }
  }

  function nothingOpen() {
    shownPath = null;
    document.body.classList.remove('has-file');
    applyView();
    document.getElementById('ed-file').textContent = '';
    document.getElementById('ed-modified').textContent = '';
    setMode('NORMAL');
    if (active) active.term.focus();
  }

  // ---------- which file is showing (text or picture) ----------
  let shownPath = null;
  const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i;
  const isImage = (file) => IMAGE_EXT.test(file);

  function showFileTab(file) {
    shownPath = file;
    for (const f of openFiles) f.el.classList.toggle('active', f.path === file);
    const name = file.split('/').pop();
    document.getElementById('ed-file').textContent = ideRoot && file.startsWith(ideRoot + '/') ? file.slice(ideRoot.length + 1) : name;
    const f = openFiles.find((o) => o.path === file);
    document.getElementById('ed-modified').textContent = f && f.kind === 'text' && editor.isModified(file) ? ' [+]' : '';
    document.body.classList.add('has-file');
    applyView();
    if (f && f.kind === 'diff') document.getElementById('ed-file').textContent = f.what.file;
    else gitView.follow(file); // the Git view shows the project of the file you're looking at
  }

  function makeFileTab(file, f) {
    const el = document.createElement('div');
    el.className = 'etab';
    const name = file.split('/').pop();
    const [glyph, tint] = iconFor(name, false);
    el.innerHTML = '<span class="ficon"></span><span class="ename"></span><button class="eclose" title="Close (:bdelete)">×</button>';
    el.querySelector('.ficon').textContent = glyph;
    el.querySelector('.ficon').style.color = tint;
    el.querySelector('.ename').textContent = name;
    el.title = file;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('eclose')) closeFile(f.path);
      else openFile(f.path);
    });
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); closeFile(f.path); } });
    document.getElementById('editor-tabs').appendChild(el);
    f.el = el;
    openFiles.push(f);
  }

  async function openFile(file) {
    const ed = ensureEditor();
    let f = openFiles.find((o) => o.path === file);
    if (!f) {
      if (isImage(file)) {
        f = { path: file, kind: 'image', view: 'image' };
        makeFileTab(file, f);
      } else {
        const res = await window.bajen.checkFile(file);
        if (res.error) { toast(res.error); return; }
        f = { path: file, kind: 'text', view: 'code' };
        makeFileTab(file, f);
        ed.open(file);
      }
    } else if (f.kind === 'text') {
      ed.open(file);
    }
    if (!openFiles.includes(f)) return; // Neovim couldn't start
    showFileTab(file);
    f.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function closeFile(file) {
    const index = openFiles.findIndex((o) => o.path === file);
    if (index === -1) return;
    const closing = openFiles[index];
    if (closing.kind === 'text' && editor.isModified(file) && !window.confirm(`${file.split('/').pop()} has changes that aren't saved. Close it anyway?`)) return;
    openFiles[index].el.remove();
    openFiles.splice(index, 1);
    const wasCurrent = shownPath === file;
    if (closing.kind === 'text') editor.close(file);
    if (!wasCurrent) return;
    shownPath = null;
    if (openFiles.length) {
      openFile(openFiles[Math.min(index, openFiles.length - 1)].path);
    } else {
      nothingOpen();
    }
  }

  async function toggleIde(force) {
    const on = force !== undefined ? force : !document.body.classList.contains('ide');
    document.body.classList.toggle('ide', on);
    applyTheme(on ? ideTheme : normalTheme);
    for (const tab of tabs) for (const p of tab.panes) p.term.options.theme = theme.terminal;
    if (on) {
      // The explorer shows the folder your terminal is in.
      const folder = active ? await window.bajen.folder(active.id) : null;
      if (folder && folder !== ideRoot) {
        ideRoot = folder;
        expanded.clear();
        await loadTree();
        if (editor) editor.cd(folder); // so find-files and grep in Neovim look in the same folder
        gitView.follow(folder);
      }
      ensureEditor();
    }
    requestAnimationFrame(fitActive);
    if (on && editor && editor.current) editor.focus();
    else if (active) active.term.focus();
  }
  document.getElementById('toggle-ide').addEventListener('click', () => toggleIde());

  function toggleSidebar() {
    document.body.classList.toggle('no-sidebar');
    document.getElementById('act-sidebar').classList.toggle('off', document.body.classList.contains('no-sidebar'));
    requestAnimationFrame(fitActive);
  }

  // Ctrl+J, Ctrl+Shift+J or the terminal button hides / shows the terminal panel, like Cursor.
  function togglePanel() {
    const hide = !document.body.classList.contains('no-panel');
    document.body.classList.toggle('no-panel', hide);
    document.getElementById('act-panel').classList.toggle('off', hide);
    if (hide) { if (editor && editor.current) editor.focus(); }
    else { requestAnimationFrame(() => { fitActive(); active && active.term.focus(); }); }
  }
  document.getElementById('act-sidebar').addEventListener('click', toggleSidebar);
  document.getElementById('act-panel').addEventListener('click', togglePanel);

  // ---------- Markdown: text, split or preview ----------
  const wrapEl = document.getElementById('editor-wrap');
  const previewEl = document.getElementById('preview');
  const isMarkdown = (file) => /\.(md|markdown|mdx)$/i.test(file);
  const currentFile = () => (shownPath ? openFiles.find((o) => o.path === shownPath) : null);
  const inEditorArea = () => document.getElementById('editor-area').contains(document.activeElement);

  const imageEl = document.getElementById('image-img');
  function applyView() {
    const f = currentFile();
    const md = !!(f && f.kind === 'text' && isMarkdown(f.path));
    const image = !!(f && f.kind === 'image');
    const diff = !!(f && f.kind === 'diff');
    const view = image ? 'image' : diff ? 'diff' : md ? f.view : 'code';
    document.body.classList.toggle('md-file', md);
    document.body.classList.toggle('image-file', image || diff);
    wrapEl.classList.remove('view-code', 'view-split', 'view-preview', 'view-image', 'view-diff');
    wrapEl.classList.add(`view-${view}`);
    for (const b of document.querySelectorAll('#md-views button')) b.classList.toggle('on', b.dataset.view === view);
    if (image) showImage(f.path);
    else if (diff) {
      document.getElementById('ed-position').textContent = '';
      document.getElementById('ed-language').textContent = 'Changes';
      loadDiff(f);
    }
    else if (view !== 'code') renderPreview();
    if (editor) editor.showState();
  }

  // Pictures open in a viewer instead of the editor. Click the picture to flip between "fit" and real size.
  function showImage(file) {
    const url = 'file://' + file.split('/').map(encodeURIComponent).join('/') + `?v=${Date.now()}`;
    imageEl.classList.remove('actual');
    imageEl.onload = () => {
      document.getElementById('ed-position').textContent = `${imageEl.naturalWidth} × ${imageEl.naturalHeight}`;
    };
    imageEl.onerror = () => { document.getElementById('ed-position').textContent = "can't show this picture"; };
    imageEl.src = url;
    const ext = file.split('.').pop().toUpperCase();
    document.getElementById('ed-language').textContent = `${ext} picture`;
    document.getElementById('ed-position').textContent = '';
  }
  imageEl.addEventListener('click', () => imageEl.classList.toggle('actual'));

  function setView(view) {
    const f = currentFile();
    if (!f || f.kind !== 'text') return;
    f.view = view;
    applyView();
    if (view === 'preview') previewEl.focus();
    else editor.focus();
  }
  for (const b of document.querySelectorAll('#md-views button')) b.addEventListener('click', () => setView(b.dataset.view));

  function renderPreview() {
    const f = currentFile();
    if (!f || !isMarkdown(f.path) || f.view === 'code') return;
    const scroll = previewEl.scrollTop;
    previewEl.innerHTML = window.renderMarkdown(editor.text(f.path), f.path);
    previewEl.scrollTop = scroll;
  }
  let previewTimer = null;
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 120);
  }

  // Links in the preview: web links open in your browser, links to other files open them here,
  // and "#heading" links scroll to that heading.
  previewEl.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href');
    if (/^https?:/i.test(href)) { window.bajen.openExternal(href); return; }
    if (href.startsWith('#')) {
      const id = decodeURIComponent(href.slice(1));
      const target = [...previewEl.querySelectorAll('h1,h2,h3,h4,h5,h6')]
        .find((h) => h.id === id || h.textContent.trim().toLowerCase().replace(/[^\w\- ]/g, '').replace(/ /g, '-') === id.toLowerCase());
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (href.startsWith('file://')) openFile(decodeURIComponent(new URL(href).pathname));
  });
  // Double-click the preview to jump back to the text.
  previewEl.addEventListener('dblclick', () => { const f = currentFile(); if (f && f.view === 'preview') setView('code'); });

  function swapFocus() {
    const inEditor = document.activeElement && document.getElementById('editor').contains(document.activeElement);
    if (inEditor || !editor || !editor.current) active && active.term.focus();
    else editor.focus();
  }

  // Drag the thin lines to resize the sidebar and the terminal panel.
  function makeResizer(id, onMove) {
    const bar = document.getElementById(id);
    bar.addEventListener('mousedown', (down) => {
      down.preventDefault();
      bar.classList.add('dragging');
      const move = (e) => onMove(e);
      const up = () => {
        bar.classList.remove('dragging');
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        fitActive();
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }
  const glassEl = document.getElementById('glass');
  makeResizer('sidebar-resizer', (e) => {
    const left = glassEl.getBoundingClientRect().left;
    const width = Math.max(160, Math.min(600, e.clientX - left));
    root.setProperty('--sidebar-w', `${width}px`);
  });
  makeResizer('preview-resizer', (e) => {
    const rect = wrapEl.getBoundingClientRect();
    const width = Math.max(200, Math.min(rect.width - 200, rect.right - e.clientX));
    root.setProperty('--preview-w', `${width}px`);
  });
  makeResizer('panel-resizer', (e) => {
    const rect = document.getElementById('center').getBoundingClientRect();
    const height = Math.max(80, Math.min(rect.height - 120, rect.bottom - e.clientY));
    root.setProperty('--panel-h', `${height}px`);
    fitActive();
  });

  // ---------- drag and drop pictures (PNG and JPEG) ----------
  // Drop a picture on a terminal: its path is typed in there, ready for a command (like kitty does).
  // Drop it on the editor in IDE mode: it opens in the picture viewer.
  const PICTURE = /\.(png|jpe?g)$/i;
  // Spaces and odd characters get a \ in front, so the path works in fish, bash and zsh.
  const shellSafe = (p) => p.replace(/([^\w/.\-~+,@%:])/g, '\\$1');

  function dropPictures(paths, target) {
    const pictures = paths.filter((p) => PICTURE.test(p));
    if (!pictures.length) {
      toast('Only PNG and JPEG pictures can be dropped here');
      return;
    }
    if (pictures.length < paths.length) toast('Left out the files that aren\'t PNG or JPEG');
    const editorArea = document.getElementById('editor-area');
    if (document.body.classList.contains('ide') && target && editorArea.contains(target)) {
      (async () => { for (const p of pictures) await openFile(p); })();
      return;
    }
    const termEl = target && target.closest && target.closest('.term');
    const pane = (active && active.panes.find((p) => p.el === termEl)) || (active && active.pane);
    if (!pane) return;
    window.bajen.input(pane.id, pictures.map(shellSafe).join(' ') + ' ');
    pane.term.focus();
  }

  // While something is dragged over the window, outline the place it would land.
  let dropMark = null;
  function markDrop(el) {
    if (dropMark === el) return;
    if (dropMark) dropMark.classList.remove('drop-here');
    dropMark = el;
    if (el) el.classList.add('drop-here');
  }
  const dropSpot = (target) => (document.body.classList.contains('ide') && document.getElementById('editor-area').contains(target)
    ? document.getElementById('editor-wrap')
    : target.closest && target.closest('.term'));
  window.addEventListener('dragover', (e) => {
    e.preventDefault(); // without this the window would try to open the file itself
    const hasFiles = e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    e.dataTransfer.dropEffect = hasFiles && dropSpot(e.target) ? 'copy' : 'none';
    markDrop(hasFiles ? dropSpot(e.target) || null : null);
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) markDrop(null); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    markDrop(null);
    const files = [...(e.dataTransfer ? e.dataTransfer.files : [])];
    const paths = files.map((f) => window.bajen.pathOf(f)).filter(Boolean);
    if (paths.length && dropSpot(e.target)) dropPictures(paths, e.target);
  });

  // ---------- start ----------
  const first = newTab({ showLogo: true });
  const firstId = first.id;
  // Start split if asked: "bajen --split" (or "--split down"), or "split" in config.json.
  // The launch option wins over the setting; "off" means no split.
  const startSplit = new URLSearchParams(location.search).get('split') || config.split || 'off';
  if (startSplit === 'right' || startSplit === 'down') splitPane(startSplit);

  // Test helpers only: open extra tabs, and type something into the first tab.
  for (let i = 1; i < testTabs; i++) setTimeout(() => newTab(), 600 * i);
  if (testInput) setTimeout(() => window.bajen.input(firstId, testInput), 4000);
  if (testSwitchTo) setTimeout(() => activate(tabs[testSwitchTo - 1]), 5500);
  if (testIde) {
    setTimeout(async () => {
      await toggleIde(true);
      for (const f of testIde.split(',')) await openFile(f.startsWith('/') ? f : `${ideRoot}/${f}`);
    }, 6000);
  }
  // Test helper only: "new-file", "new-folder" or "rename:<name>" in the explorer, 8 seconds in.
  // "git" shows the Git view; "git:a|b" then clicks the rows called a and b, one after the other.
  if (testAction) {
    setTimeout(() => {
      if (testAction === 'new-file') newItem(false);
      else if (testAction === 'new-folder') newItem(true);
      else if (testAction.startsWith('view:')) setView(testAction.slice(5));
      else if (testAction === 'git' || testAction.startsWith('git:')) {
        showSide('git');
        testAction.slice(4).split('|').filter(Boolean).forEach((name, i) => setTimeout(() => {
          const row = [...document.querySelectorAll('#git-view .node')].find((r) => r.querySelector('.fname').textContent.startsWith(name));
          if (row) row.click(); else console.log(`no row called ${name}`);
        }, 1500 * (i + 1)));
      }
      // "docker" shows the Docker view; "docker:Stop web|Logs of web" then clicks the buttons with those names.
      else if (testAction === 'docker' || testAction.startsWith('docker:')) {
        showSide('docker');
        testAction.slice(7).split('|').filter(Boolean).forEach((name, i) => setTimeout(() => {
          const b = document.querySelector(`#docker-view [aria-label="${name}"]`);
          if (b) b.click(); else console.log(`no button called ${name}`);
        }, 2500 * (i + 1)));
      }
      else if (testAction === 'leave-ide') toggleIde(false);
      else if (testAction === 'hide-panel') togglePanel();
      else if (testAction.startsWith('drop:')) dropPictures(testAction.slice(5).split('+'), active.pane.el);
      else if (testAction.startsWith('drop-editor:')) dropPictures(testAction.slice(12).split('+'), document.getElementById('editor'));
      else if (testAction.startsWith('split:')) testAction.slice(6).split('+').forEach((d) => splitPane(d));
      else if (testAction.startsWith('rename:')) {
        const row = [...treeEl.querySelectorAll('.node')].find((r) => r.bajenNode && r.bajenNode.entry.name === testAction.slice(7));
        if (row) renameItem(row.bajenNode);
      }
    }, 8000);
  }
})();
