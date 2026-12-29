// BAJEN: what you see inside the window.
// A tab bar on top, one real terminal per tab in the middle (each with its own fish, so ls, cd,
// ssh and nvim all work), and a status bar at the bottom. The first tab shows the logo.

(async function () {
  const { config, configFile, theme: normalTheme, ideTheme: firstIdeTheme, icons: firstIcons, logo, ideLogo, testInput, testTabs, testSwitchTo, testIde, testAction, remember, reopen, session } = await window.bajen.getSettings();

  // ---------- theme colours on the window ----------
  // The normal view and the IDE view each have their own theme ("theme" and "ideTheme" in config.json).
  // "theme" is the one showing now; toggleIde switches it.
  let theme = normalTheme;
  let ideTheme = firstIdeTheme; // the theme picker changes it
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
    // Things that lie on top get a little lighter in a dark theme, and a little darker in a light one.
    root.setProperty('--lift', theme.light ? '0, 0, 0' : '255, 255, 255');
    root.setProperty('--lift-soft', theme.light ? '0, 0, 0' : '243, 245, 251');
    for (const name of ['modified', 'staged', 'untracked', 'added', 'renamed', 'deleted', 'conflict', 'ignored']) {
      if (theme.git && theme.git[name]) root.setProperty(`--git-${name}`, theme.git[name]); else root.removeProperty(`--git-${name}`);
    }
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
      // (the normal text colour can still change with the theme afterwards, a fixed one can't)
      const plain = theme.logoColor && theme.logoColor !== theme.terminal.foreground ? colour(theme.logoColor) : '';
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
  let firstFolder = null; // where the first terminal starts, if BAJEN opens where you left off
  // The code in BAJEN IDE has its own size and font. Ctrl + and Ctrl - change both sizes together.
  const editorFontSize = () => Math.max(7, (config.editorFontSize || config.fontSize) + fontSize - config.fontSize);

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
  function makePane(tab, placeIt, startFrom, { showLogo = false, logs = null, run = null } = {}) {
    const id = `term-${Date.now()}-${nextPane++}`;
    const { term, fit } = makeTerminal();
    const el = document.createElement('div');
    el.className = 'term';
    const pane = { id, term, fit, el, webgl: null, tab, logs, run }; // logs: { id, name } of a container, in a log tab
    placeIt(el);
    term.open(el);
    fit.fit();
    if (showLogo) term.write(logoText());

    term.onData((data) => { if (pane.ended) { if (data === '\r') closePane(pane); } else window.bajen.input(id, data); });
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
    window.bajen.start(id, term.cols, term.rows, startFrom, logs && logs.id, firstFolder, run && { args: run.args, cwd: run.cwd, env: run.env });
    return pane;
  }

  // Works around a bug in xterm's WebGL drawing: dim and italic text on the normal see-through background
  // gets a solid black box behind it. xterm stores "dim" in the same number as the background colour, so it
  // thinks the text has a background of its own. Here those boxes are shrunk to nothing; real background
  // colours and inverse text are left alone. This uses xterm's private parts, so if an xterm update renames
  // them, the fix switches itself off (the boxes come back, nothing else breaks).
  // It also makes the line you're on in Neovim see-through: nvim-look.lua gives it the ACTIVE_LINE colour
  // (3.5% text colour over the sky colour), and here that is drawn as 3.5% text colour over the real scene.
  let ACTIVE_LINE, ACTIVE_LINE_DRAWN;
  function setActiveLine() {
    ACTIVE_LINE = parseInt(mix(ideTheme.window.skyTop, ideTheme.terminal.foreground, 0.035).slice(1), 16);
    ACTIVE_LINE_DRAWN = hexRgb(ideTheme.terminal.foreground).split(', ').map((v) => v / 255);
  }
  setActiveLine();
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

  function newTab({ showLogo = false, logs = null, run = null } = {}) {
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
    const pane = makePane(tab, (paneEl) => box.appendChild(paneEl), startFrom, { showLogo, logs, run });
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
    showPanel('terminal');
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
    // What a program you debugged has written stays until you've read it.
    if (pane && pane.run) { pane.ended = true; pane.term.write('\r\n\x1b[2mThe program has ended. Press Enter to close this.\x1b[0m\r\n'); return; }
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
      if (!info) { if (tab.pane && tab.pane.run) tab.el.querySelector('.title').textContent = `debug · ${tab.pane.run.name}`; continue; }
      const name = info.program ? info.program.split('/').pop() : '';
      const program = name && !SHELLS.includes(name) ? name : null;
      const folder = shortFolder(info.folder, info.home);
      tab.el.querySelector('.title').textContent = tab.pane.run ? `debug · ${tab.pane.run.name}` : tab.pane.logs ? `logs · ${tab.pane.logs.name}` : program ? `${program} · ${folder}` : folder;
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
    for (const ed of Object.values(editors)) ed.setFontSize(editorFontSize());
    fitActive();
  }

  // Copy and paste belong to the terminal itself.
  function handleKeys(e, tab) {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    const key = e.key.toLowerCase();
    if (key === 'c' || key === 'v') e.preventDefault(); // or the browser pastes too, and you get everything twice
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
  const inIde = () => document.body.classList.contains('ide');
  // Debugging in BAJEN IDE uses the same keys as Cursor. The terminal keeps them, unless a program is being debugged.
  function debugKey(e) {
    if (editorMode !== 'cursor' || !inIde() || e.altKey || e.metaKey || !(debug.on || inEditorArea() || document.body.classList.contains('side-debug'))) return null;
    const keys = { F5: debug.goOn, 'Shift+F5': () => debug.stop(), 'Ctrl+Shift+F5': debug.again, F9: debug.toggleHere, ...(debug.on ? { F10: debug.over, F11: debug.into, 'Shift+F11': debug.out } : {}) };
    return keys[`${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`] || null;
  }
  function appShortcut(e) {
    if (settings.showing) return (e.ctrlKey && e.key === ',' && settings.hide) || null;
    if (/^F\d+$/.test(e.key)) return debugKey(e);
    if (!e.ctrlKey || e.altKey || e.metaKey) return null;
    const key = e.key.toLowerCase();
    if (e.shiftKey) {
      if (key === 't') return () => newTab();
      if (key === 'w') return () => active && closePane(active.pane); // the pane you're in (the tab, if it's the only one)
      if (key === 'd') return () => (editorMode === 'cursor' && inIde() && inEditorArea() ? splitEditor() : splitPane('right')); // splits what you're in
      if (key === 's') return () => splitPane('down');
      // Ctrl+Shift+arrows move between panes, but only when the tab is split (otherwise the shell gets them).
      const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
      if (arrows[key] && active && active.panes.length > 1 && !(inIde() && inEditorArea())) return () => moveFocus(...arrows[key]);
      if (key === 'n') return () => window.bajen.newWindow();
      // BAJEN IDE and Neovim mode: the key of the one you're in goes back to the terminal, the other one switches to it.
      if (key === 'e') return () => ideKey('cursor');
      if (key === 'x') return () => ideKey('neovim');
      if (key === 'f') return async () => { await showSide('search'); };
      if (key === 'p' && document.body.classList.contains('ide')) return () => finder.quickOpen('>');
      if (key === 'g') return () => showSide(gitShowing() ? 'files' : 'git');
      if (key === 'b') return () => document.body.classList.contains('ide') && toggleSidebar();
      if (key === 'j') return () => document.body.classList.contains('ide') && togglePanel();
      if (key === 'm' && document.body.classList.contains('ide')) return () => toggleProblems();
      // In a Markdown file, Ctrl+Shift+V flips between the text and the preview (like Cursor).
      // Anywhere else it stays "paste" for the terminal.
      if (key === 'v' && inEditorArea() && currentFile() && currentFile().kind === 'text' && hasPreview(currentFile().path)) {
        return () => setView(currentFile().view === 'code' ? 'preview' : 'code');
      }
      if (key === 'tab') return () => step(-1);
      // Text size with Shift held too. On a Swedish keyboard Shift makes + a ?, - a _ and 0 a =.
      if (key === '+' || (key === '?' && e.code === 'Minus') || (key === '=' && e.code !== 'Digit0')) return () => setFontSize(fontSize + 1);
      if (key === '_' || key === '-') return () => setFontSize(fontSize - 1);
      if (key === '=' || key === ')') return () => setFontSize(config.fontSize);
      return null;
    }
    if (key === 'tab') return () => step(1);
    if (key === ',') return () => settings.show();
    // While you're in the editor in BAJEN IDE, these do what they do in Cursor. The terminal keeps its own.
    if (editorMode === 'cursor' && document.body.classList.contains('ide') && inEditorArea()) {
      if (key === 'w') return () => { if (split.focused) split.close(split.shown); else if (shownPath) closeFile(shownPath); };
      if (key === '\\') return () => splitEditor();
      if (key === 'b') return () => toggleSidebar();
      if (key === "'" || key === '/') return () => editor.run('editor.action.commentLine'); // ' is where / is on a Swedish keyboard
    }
    // Only in BAJEN IDE: elsewhere Ctrl+P stays "previous command" for the shell.
    if (key === 'p' && document.body.classList.contains('ide')) return () => finder.quickOpen();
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

  // ---------- BAJEN IDE: file sidebar, editor and the terminal as a panel underneath ----------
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

  // A question in the middle of the window. Gives the number of the button you picked, or -1 for Esc.
  let answerAsk = null;
  function askBox(title, text, buttons) {
    if (answerAsk) answerAsk(-1);
    const el = document.getElementById('ask');
    const before = document.activeElement;
    document.getElementById('ask-title').textContent = title;
    document.getElementById('ask-text').textContent = text;
    const row = document.getElementById('ask-buttons');
    row.innerHTML = '';
    return new Promise((resolve) => {
      answerAsk = (n) => {
        answerAsk = null;
        el.classList.remove('show');
        if (before && before.isConnected) before.focus();
        resolve(n);
      };
      buttons.forEach((label, i) => {
        const b = document.createElement('button');
        b.className = `wide-button${i ? ' quiet' : ''}`;
        b.textContent = label;
        b.addEventListener('click', () => answerAsk && answerAsk(i));
        row.appendChild(b);
      });
      el.classList.add('show');
      row.firstChild.focus();
    });
  }
  document.getElementById('ask').addEventListener('keydown', (e) => {
    e.stopPropagation();
    const all = [...document.querySelectorAll('#ask-buttons button')];
    const by = { ArrowRight: 1, ArrowLeft: -1, Tab: e.shiftKey ? -1 : 1 }[e.key];
    if (e.key === 'Escape' && answerAsk) answerAsk(-1);
    else if (by) all[(all.indexOf(document.activeElement) + by + all.length) % all.length].focus();
    else return;
    e.preventDefault();
  });

  // Closing BAJEN with text that isn't saved: main.js waits for the answer here.
  const isReal = (f) => f.kind !== 'diff' && f.page !== 'database'; // a tab with a file on disk
  const unsavedFiles = () => (editor ? editor.unsaved().files : []);
  const listNames = (files) => files.slice(0, 8).map((p) => p.split('/').pop()).join(', ') + (files.length > 8 ? ` and ${files.length - 8} more` : '');
  let closing = false;
  window.bajen.onClosing(async () => {
    if (closing) return;
    closing = true;
    if (editor && editor.autoSave) await editor.saveAll();
    const { files, untitled } = editor ? editor.unsaved() : { files: [], untitled: 0 };
    const what = [files.length && listNames(files), untitled && (untitled === 1 ? 'a page without a name' : `${untitled} pages without a name`)].filter(Boolean).join(' and ');
    const buttons = files.length ? ['Save and close', "Don't save", 'Cancel'] : ["Don't save", 'Cancel'];
    const answer = !what ? "Don't save" : buttons[await askBox('Save your changes before closing?', `Not saved: ${what}. If you don't save, the changes are lost.`, buttons)];
    if (answer === "Don't save") { window.bajen.closeNow(); return; }
    if (answer === 'Save and close') {
      const failed = await editor.saveAll();
      if (!failed && !untitled) { window.bajen.closeNow(); return; }
      toast(failed ? `Couldn't save ${failed}` : 'Give the page without a name one first: type :w and a name');
    }
    closing = false;
    if (!tabs.length) newTab(); // the last terminal was already closed
  });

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
  function ownIcon(name, isDir, open) {
    if (isDir) return [open ? '\uf07c' : '\uf07b', P('brightBlue')];
    if (name === '.gitignore') return ['\ue702', P('red')];
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    const [glyph, colour] = ICONS[ext] || ['\uf15b', 'brightBlack'];
    return [glyph, P(colour)];
  }

  const icons = window.startIcons(ownIcon);
  const iconFor = icons.paint; // iconFor(element, name, isDir, open)
  icons.use(firstIcons);

  // What the explorer shows of each open folder, to notice when something changes on disk.
  const listed = new Map(); // folder -> { stamp, names }
  const namesOf = (entries) => entries.map((e) => `${e.dir ? 'd' : 'f'}${e.name}`).join('/');

  async function renderFolder(dir, depth, into) {
    const { entries, error, stamp } = await window.bajen.listFolder(dir);
    listed.set(dir, { stamp: error ? null : stamp, names: namesOf(entries) });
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
      row.innerHTML = `<span class="chev">${entry.dir ? '\u203a' : ''}</span><span class="ficon"></span><span class="fname"></span><span class="gmark"></span>`;
      iconFor(row.querySelector('.ficon'), entry.name, entry.dir, expanded.has(entry.path));
      row.querySelector('.fname').textContent = entry.name;
      into.appendChild(row);

      const children = document.createElement('div');
      into.appendChild(children);
      const node = { entry, depth, row, children };
      row.bajenNode = node;
      markRow(row);
      if (entry.path === selectedPath) select(node);
      if (entry.dir && expanded.has(entry.path)) await renderFolder(entry.path, depth + 1, children);

      row.addEventListener('click', async () => {
        select(node);
        if (entry.dir) await toggleFolder(node);
        else openFile(entry.path);
      });
      canDrag(row, { entry });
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
      marksDue = 0; // it may belong to another project
    } else {
      expanded.delete(entry.path);
      listed.delete(entry.path);
      children.innerHTML = '';
      row.classList.remove('open');
    }
    iconFor(row.querySelector('.ficon'), entry.name, true, open);
  }

  // One load at a time, so quick clicks on the buttons never list everything twice.
  let treeLoading = Promise.resolve();
  function loadTree() {
    treeLoading = treeLoading.catch(() => {}).then(drawTree);
    return treeLoading;
  }
  async function drawTree() {
    if (!ideRoot) return;
    const home = (await window.bajen.info(active.id))?.home || '';
    document.getElementById('side-root').textContent = ideRoot === home ? '~' : ideRoot.split('/').pop();
    projectToggle.title = ideRoot;
    // Drawn on the side first and then swapped in, so the list never blinks.
    let fresh;
    let opened;
    do { // again if you opened or closed a folder meanwhile
      opened = [...expanded].join('\n');
      fresh = document.createElement('div');
      listed.clear();
      await renderFolder(ideRoot, 0, fresh);
    } while (opened !== [...expanded].join('\n'));
    if (treeEl.querySelector('.naming')) { treeStale = true; return; } // you're typing a name: wait
    const scroll = treeEl.scrollTop;
    treeEl.replaceChildren(...fresh.childNodes);
    treeEl.scrollTop = scroll;
    const chosen = selectedPath && [...treeEl.querySelectorAll('.node')].find((r) => r.bajenNode && r.bajenNode.entry.path === selectedPath);
    if (chosen) select(chosen.bajenNode); else selectedNode = null;
    marksDue = 0;
  }

  // ---------- the explorer keeps itself up to date ----------
  let treeStale = false;  // something changed while you were typing a name
  let marks = [];         // per project: { repo, letters: { path: letter }, incoming: the same, ignored: Set, folders: Map }
  let marksShown = '';
  let marksDue = 0;       // when to ask git again

  const INCOMING_NAMES = { A: 'new', D: 'deleted', R: 'renamed' };
  const MARK_NAMES = { A: 'new', U: "new, git doesn't follow it yet", M: 'changed', T: 'changed', R: 'renamed', C: 'copied', '!': 'conflict' };
  // The kinds that have a colour of their own in Cursor.
  const markKind = (l, staged) => ({ '!': 'conflict', U: 'untracked', A: 'added', R: 'renamed', C: 'renamed', D: 'deleted' }[l] || (staged ? 'staged' : 'modified'));
  const parentOf = (p) => p.slice(0, p.lastIndexOf('/'));

  // What git says about a file or folder: { project, letter, kind, incoming, ignored }.
  function gitOf(path, isDir) {
    const project = marks.filter((m) => path === m.repo || path.startsWith(`${m.repo}/`)).sort((a, b) => b.repo.length - a.repo.length)[0];
    if (!project) return {};
    let letter = project.letters[path] || '';
    let kind = (isDir && project.folders.get(path)) || (letter && markKind(letter, project.staged.has(path)));
    // Inside a new or an ignored folder everything is new or ignored.
    for (let p = path; p.length > project.repo.length; p = parentOf(p)) {
      if (project.ignored.has(p)) { kind = 'ignored'; break; }
      if (project.letters[p] === 'U') { if (!kind) { letter = 'U'; kind = 'untracked'; } break; }
    }
    return { project, letter, kind, incoming: !isDir && project.incoming[path], ignored: kind === 'ignored' };
  }
  const lettersOf = ({ letter, incoming }) => [letter, incoming && `\u2193${incoming}`].filter(Boolean).join(', ');
  const wordsFor = ({ letter, incoming }) => [letter && (MARK_NAMES[letter] || 'changed'), incoming && `${INCOMING_NAMES[incoming] || 'changed'} online, not pulled yet`].filter(Boolean);

  // Marks one row like Cursor: its name in the colour of the change, with a letter on files (and a \u2193 if the change is
  // online and not pulled yet) or a faint dot on folders with changes inside. Ignored ones are dim.
  function markRow(row) {
    const { entry } = row.bajenNode;
    const git = gitOf(entry.path, entry.dir);
    const dot = entry.dir && !!git.kind && !git.ignored;
    row.dataset.git = git.kind || '';
    // Outside a git project, the hidden files are the faded ones.
    row.classList.toggle('hidden-file', (!git.project || entry.path === git.project.repo) && entry.hidden);
    const mark = row.querySelector('.gmark');
    mark.textContent = dot ? '\uea71' : entry.dir ? '' : lettersOf(git);
    mark.classList.toggle('dot', dot);
    row.title = [entry.path, ...(entry.dir ? (dot ? ['has changes'] : []) : wordsFor(git))].join(' \u00b7 ');
  }
  // The file tabs get the same colours and letters.
  function markTab(f) {
    if (!isReal(f)) return;
    const git = gitOf(f.path, false);
    f.el.dataset.git = git.kind || '';
    f.el.querySelector('.gmark').textContent = lettersOf(git);
    f.el.title = [f.path, ...wordsFor(git)].join(' \u00b7 ');
  }

  async function refreshMarks() {
    const started = Date.now();
    const root = ideRoot;
    const found = await window.bajen.gitMarks([...listed.keys(), ...split.files.map((f) => parentOf(f.path)), ...openFiles.filter((f) => isReal(f)).map((f) => parentOf(f.path))]);
    // Ask again in 3 seconds, or later in a very big project where git is slow.
    marksDue = Date.now() + Math.max(3000, (Date.now() - started) * 10);
    const now = JSON.stringify(found);
    if (root !== ideRoot || now === marksShown) return;
    marksShown = now;
    marks = found.map(({ repo, letters, staged, incoming, ignored, ahead, behind }) => {
      const stagedOnly = new Set(staged);
      const folders = new Map(); // the ones with changes inside, with the most important kind
      const weight = { untracked: 1, added: 1, renamed: 1, modified: 2, staged: 2, conflict: 4 }; // as in Cursor
      for (const [file, letter] of Object.entries(letters)) {
        if (letter === 'D') continue; // it isn't in the list any more
        const kind = markKind(letter, stagedOnly.has(file));
        for (let p = parentOf(file); p.length >= repo.length; p = parentOf(p)) {
          if (!(weight[folders.get(p)] >= weight[kind])) folders.set(p, kind);
        }
      }
      return { repo, ahead, behind, letters, staged: stagedOnly, incoming, folders, ignored: new Set(ignored) };
    });
    for (const row of treeEl.querySelectorAll('.node')) if (row.bajenNode) markRow(row);
    openFiles.forEach(markTab);
    split.files.forEach(markTab);
    // Commits to pull or push, for the project in the explorer.
    const here = marks.find((m) => m.repo === root || (root && root.startsWith(`${m.repo}/`)));
    syncEl.textContent = here ? [here.behind && `\u2193${here.behind}`, here.ahead && `\u2191${here.ahead}`].filter(Boolean).join(' ') : '';
    syncEl.title = here ? [here.behind && `${here.behind} to pull`, here.ahead && `${here.ahead} to push`].filter(Boolean).join(', ') : '';
  }

  const syncEl = document.getElementById('status-sync');
  syncEl.addEventListener('click', () => showSide('git'));
  // Ask what's new online every few minutes, like Cursor. Nothing in your files changes until you pull.
  setInterval(async () => {
    if (config.autoFetch === false || document.hidden || !ideRoot || !inIde()) return;
    const repo = await window.bajen.gitFind(ideRoot);
    if (!repo) return;
    const res = await window.bajen.gitAutoFetch(repo);
    if (!res.skipped && !res.error) marksDue = 0;
  }, 10000);

  // Has anything been added, removed or renamed in the folders that are showing?
  async function treeChanged() {
    const dirs = [...listed.keys()];
    const stamps = await window.bajen.folderStamps(dirs);
    for (const [i, dir] of dirs.entries()) {
      const old = listed.get(dir);
      if (!old || old.stamp === stamps[i]) continue;
      const { entries, stamp, error } = await window.bajen.listFolder(dir);
      if (error || namesOf(entries) !== old.names) return true;
      old.stamp = stamp; // a file was replaced by itself, as many programs do when they save
    }
    return false;
  }

  let treeBusy = false;
  setInterval(async () => {
    if (treeBusy || dragged || !ideRoot || document.hidden || !document.body.classList.contains('ide') || treeEl.querySelector('.naming')) return;
    const showing = !!treeEl.offsetParent;
    if (!showing && !openFiles.length) return;
    treeBusy = true;
    try {
      if (showing && (treeStale || await treeChanged())) { treeStale = false; await loadTree(); }
      if (Date.now() >= marksDue) await refreshMarks();
    } finally { treeBusy = false; }
  }, 1000);
  document.getElementById('side-refresh').addEventListener('click', () => { loadTree(); finder.again(); });
  document.getElementById('side-collapse').addEventListener('click', () => { expanded.clear(); loadTree(); });

  // The project's own row, like Cursor's: click it to fold the whole list away.
  const projectToggle = document.getElementById('project-toggle');
  function openProject(open) {
    projectToggle.setAttribute('aria-expanded', String(open));
    treeEl.classList.toggle('folded', !open);
  }
  projectToggle.addEventListener('click', () => openProject(projectToggle.getAttribute('aria-expanded') !== 'true'));
  document.getElementById('project-row').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    select(null);
    showMenu(e.clientX, e.clientY, null);
  });

  // ---------- new file, new folder, rename ----------

  // A small text box in the explorer, like Cursor's. Enter confirms, Esc (or clicking away) cancels.
  function askName({ into, before, depth, isDir, value = '', selectStem = false }) {
    return new Promise((resolve) => {
      const row = document.createElement('div');
      row.className = 'node naming';
      row.style.paddingLeft = `${6 + depth * 14}px`;
      row.innerHTML = '<span class="chev"></span><span class="ficon"></span><input class="name-input" spellcheck="false">';
      iconFor(row.querySelector('.ficon'), value || (isDir ? 'folder' : 'file'), isDir, false);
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
    openProject(true);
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
    if (await movePath(entry.path, `${parentOf(entry.path)}/${name}`)) toast(`Renamed to ${name}`);
  }

  async function movePath(from, to) {
    const res = await window.bajen.rename(from, to);
    if (res.error) { toast(res.error); return false; }

    // Open files (and files inside a renamed folder) follow along to their new name.
    if (editor) editor.renamePath(from, to);
    split.rename(from, to);
    debug.rename(from, to);
    pages.rename(from, to);
    for (const f of openFiles) {
      if (f.path === from || f.path.startsWith(from + '/')) {
        f.path = to + f.path.slice(from.length);
        const fname = f.path.split('/').pop();
        f.el.title = f.path;
        f.el.querySelector('.ename').textContent = fname;
        iconFor(f.el.querySelector('.ficon'), fname);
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
    return true;
  }

  // ---------- drag: files and folders into other folders, and file tabs into another order ----------
  let dragged = null; // { entry } from the explorer, or { tab }
  let dropRow = null;
  let openTimer = null;
  function canDrag(el, what) {
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      dragged = what;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-bajen', '1');
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => { dragged = null; el.classList.remove('dragging'); markFolder(null); });
  }
  function markFolder(row) {
    if (dropRow === row) return;
    clearTimeout(openTimer);
    if (dropRow) dropRow.classList.remove('drop-into');
    dropRow = row;
    if (!row) return;
    row.classList.add('drop-into');
    const node = row.bajenNode;
    if (node && node.entry.dir) openTimer = setTimeout(() => dragged && toggleFolder(node, true), 700); // stay on a folder to open it
  }
  // The folder something would land in, or null if it can't go there.
  function dropFolder(target) {
    if (!dragged || !dragged.entry) return null;
    const from = dragged.entry.path;
    const row = target.closest('.node');
    const node = row && row.bajenNode;
    const folder = !node ? ideRoot : node.entry.dir ? node.entry.path : parentOf(node.entry.path);
    if (folder === parentOf(from) || folder === from || folder.startsWith(`${from}/`)) return null;
    const shown = node && node.entry.dir ? row : [...treeEl.querySelectorAll('.node')].find((r) => r.bajenNode && r.bajenNode.entry.path === folder);
    return { folder, row: shown || treeEl };
  }
  treeEl.addEventListener('dragover', (e) => {
    if (!dragged) return;
    e.preventDefault();
    e.stopPropagation();
    const to = dropFolder(e.target);
    e.dataTransfer.dropEffect = to ? 'move' : 'none';
    markFolder(to && to.row);
  });
  treeEl.addEventListener('dragleave', (e) => { if (!treeEl.contains(e.relatedTarget)) markFolder(null); });
  treeEl.addEventListener('drop', async (e) => {
    if (!dragged) return;
    e.preventDefault();
    e.stopPropagation();
    const to = dropFolder(e.target);
    const { entry } = dragged;
    dragged = null;
    markFolder(null);
    if (!to) return;
    const name = to.folder.split('/').pop();
    if (await askBox(`Move ${entry.name} to ${name}?`, entry.dir ? 'Everything in the folder comes along.' : '', ['Move', 'Cancel']) !== 0) return;
    expanded.add(to.folder);
    if (await movePath(entry.path, `${to.folder}/${entry.name}`)) toast(`Moved to ${name}`);
  });

  const fileTabsEl = document.getElementById('editor-tabs');
  fileTabsEl.addEventListener('dragover', (e) => {
    if (!dragged || !dragged.tab) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    // The tab moves along while you drag.
    const mine = dragged.tab.el;
    const over = e.target.closest('.etab');
    if (!over) { if (e.target === fileTabsEl && fileTabsEl.lastElementChild !== mine) fileTabsEl.appendChild(mine); }
    else if (over !== mine) {
      const box = over.getBoundingClientRect();
      const after = [...fileTabsEl.children].indexOf(mine) < [...fileTabsEl.children].indexOf(over);
      // Only once the pointer is past the middle, so tabs of different widths don't jump back and forth.
      if (after ? e.clientX > box.left + box.width / 2 : e.clientX < box.left + box.width / 2) fileTabsEl.insertBefore(mine, after ? over.nextSibling : over);
    }
    const order = [...fileTabsEl.children];
    openFiles.sort((a, b) => order.indexOf(a.el) - order.indexOf(b.el));
  });
  fileTabsEl.addEventListener('drop', (e) => { if (dragged) { e.preventDefault(); e.stopPropagation(); } });

  // Moves it to the trash, after asking. Its open tabs close too.
  async function trashItem(node) {
    if (!node) return;
    const { path, name, dir } = node.entry;
    const inside = (p) => p === path || p.startsWith(path + '/');
    const files = openFiles.filter((f) => isReal(f) && inside(f.path));
    const unsaved = files.some((f) => f.kind === 'text' && editor.isModified(f.path));
    if (!window.confirm(`Move ${dir ? 'the folder ' : ''}"${name}"${dir ? ' and everything in it' : ''} to the trash?${unsaved ? "\n\nIt has changes that aren't saved. Those will be lost." : ''}`)) return;
    const res = await window.bajen.trash(path);
    if (res.error) { toast(res.error); return; }
    // The tab you're looking at goes last, so none of the others is shown on the way.
    files.sort((a, b) => (a.path === shownPath) - (b.path === shownPath));
    for (const f of [...split.files]) if (inside(f.path)) split.forget(f.path);
    for (const f of files) closeFile(f.path, true);
    for (const p of [...expanded]) if (inside(p)) expanded.delete(p);
    if (selectedPath && inside(selectedPath)) selectedPath = null;
    await loadTree();
    toast(`Moved ${name} to the trash`);
  }

  // Ctrl+P and the search box.
  const finder = window.startFinder({
    iconFor,
    openFile: (file, at) => openFile(file, at),
    root: () => ideRoot,
    ask: askBox,
    toast,
    unsaved: unsavedFiles,
    settle: async () => { if (editor && editor.autoSave) await editor.saveAll(); },
    reload: () => { if (editor) editor.reload(); marksDue = 0; },
    commands: () => commands(),
    openPaths: () => openFiles.filter((f) => isReal(f) && f.path.startsWith(`${ideRoot}/`)).map((f) => f.path.slice(ideRoot.length + 1)).reverse(),
  });

  // ---------- the side panel: Files, Search, Git or Docker ----------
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
  const sidesEl = document.getElementById('diff-sides');
  const howEl = document.getElementById('diff-how');
  let together = false; // one list instead of side by side
  howEl.addEventListener('click', () => { together = !together; const f = currentFile(); if (f && f.kind === 'diff') loadDiff(f); });
  document.getElementById('diff-up').addEventListener('click', () => editor.nextChange('previous'));
  document.getElementById('diff-down').addEventListener('click', () => editor.nextChange('next'));
  // In BAJEN IDE: old and new next to each other. Gives false if that doesn't work for this file (a picture, or far too big).
  async function loadSides(f) {
    const res = await window.bajen.gitSides(f.what.repo, f.what);
    if (currentFile() !== f || editorMode !== 'cursor') return true;
    if (res.error || !res.sides) return false;
    diffEl.classList.add('sides'); // shown first: it measures itself
    await editor.showDiff(sidesEl, f.what.file, res.sides, together);
    return true;
  }
  async function loadDiff(f) {
    const { what } = f;
    howEl.textContent = together ? 'Side by side' : 'One list';
    document.getElementById('diff-title').textContent = what.file;
    document.getElementById('diff-about').textContent = what.hash ? `in commit ${what.hash.slice(0, 7)}` : what.staged ? 'ready to commit (staged)' : 'since the last commit';
    document.getElementById('diff-open').style.display = !what.hash && what.letter === 'D' ? 'none' : '';
    if (editorMode === 'cursor' && await loadSides(f)) return;
    if (currentFile() !== f) return;
    diffEl.classList.remove('sides');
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
    ask: askBox,
    toast,
    // Text that isn't saved doesn't come along in a commit, so ask first (like Cursor).
    beforeCommit: async (repo) => {
      if (editor && editor.autoSave) await editor.saveAll();
      const files = unsavedFiles().filter((p) => p.startsWith(`${repo}/`));
      if (!files.length) return true;
      const answer = await askBox('Save before committing?', `Not saved: ${listNames(files)}. Only saved text gets into the commit.`, ['Save and commit', 'Commit anyway', 'Cancel']);
      if (answer === 0) {
        const failed = await editor.saveAll();
        if (failed) toast(`Couldn't save ${failed}`);
        return !failed;
      }
      return answer === 1;
    },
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
  const database = window.startDatabase({ root: () => ideRoot, toast, ask: (...what) => askBox(...what), openPage: (path) => openFile(path, undefined, true) });
  document.getElementById('database-refresh').addEventListener('click', () => database.refresh());

  async function showSide(side) {
    if (!document.body.classList.contains('ide')) await toggleIde(true);
    if (document.body.classList.contains('no-sidebar')) toggleSidebar();
    document.body.classList.toggle('side-search', side === 'search');
    document.body.classList.toggle('side-git', side === 'git');
    document.body.classList.toggle('side-docker', side === 'docker');
    document.body.classList.toggle('side-debug', side === 'debug');
    document.body.classList.toggle('side-tests', side === 'tests');
    if (side === 'tests') tests.draw();
    if (side === 'debug') debug.drawView();
    for (const b of document.querySelectorAll('#side-switch [data-side]')) b.classList.toggle('on', b.dataset.side === side);
    if (side === 'search') finder.focusSearch();
    document.body.classList.toggle('side-database', side === 'database');
    if (side === 'database') database.show(); else database.hide();
    if (side === 'docker') dockerView.show(); else dockerView.hide();
    if (side !== 'git') { gitView.hide(); return; }
    // The project of the file you're looking at, else of the explorer's folder, else of the terminal's folder.
    const f = currentFile();
    await gitView.show([f && isReal(f) ? f.path : null, ideRoot, active && await window.bajen.folder(active.id)]);
  }
  // Clicking the icon of the view that's already showing hides the panel, like in Cursor.
  document.getElementById('open-settings').addEventListener('click', () => settings.show());
  for (const b of document.querySelectorAll('#side-switch [data-side]')) b.addEventListener('click', () => {
    if (b.classList.contains('on') && !document.body.classList.contains('no-sidebar')) toggleSidebar();
    else showSide(b.dataset.side);
  });

  // Right-click menu.
  const menuEl = document.createElement('div');
  menuEl.id = 'context-menu';
  document.body.appendChild(menuEl);
  function showMenu(x, y, node) {
    const items = [
      ['New File', () => newItem(false)],
      ['New Folder', () => newItem(true)],
    ];
    if (node && !node.entry.dir && editorMode === 'cursor' && !isImage(node.entry.path) && !pageOf(node.entry.path)) {
      items.unshift(['Open to the Side', () => openToSide(node.entry.path)], null);
    }
    if (node && !node.entry.dir && /\.html?$/i.test(node.entry.path)) items.unshift(['Open with Live Server', () => goLive(node.entry.path)], null);
    if (node) {
      items.push(null);
      items.push(['Rename', () => renameItem(node), 'F2']);
      items.push(['Copy Path', () => { window.bajen.copy(node.entry.path); toast('Path copied'); }]);
      items.push(null);
      items.push(['Delete', () => trashItem(node), 'Del']);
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
    menuEl.style.top = `${Math.min(y, window.innerHeight - 200)}px`;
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
    if (e.key === 'Delete' && node) { e.preventDefault(); trashItem(node); }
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
  function createNeovim() {
    const parent = document.getElementById('editor');
    let pane = null;       // { id, term, fit, el, webgl }
    let current = null;    // the file Neovim shows
    let modified = new Set();
    let untitled = 0;      // pages with text but no name
    let onSaved = null;    // waiting for Neovim to say how saving went
    let text = { path: null, text: '' }; // the Markdown file being edited, for the preview
    let last = null;       // Neovim's last report
    let seq = 0;           // number of the last thing we asked Neovim to do

    function ask(type, more) {
      if (!pane) return;
      const message = { type, seq: ++seq, ...more };
      if (pane.waiting) pane.waiting.push(message); // still starting
      else window.bajen.nvimSend(pane.id, message);
    }

    const paneTheme = (t) => ({ ...t.terminal, cursor: mix(t.window.skyTop, t.terminal.foreground, 0.55) }); // a soft cursor
    function setTheme(next) {
      if (!pane) return;
      pane.term.options.theme = paneTheme(next);
      const message = { type: 'theme', theme: next };
      if (pane.waiting) pane.waiting.push(message); else window.bajen.nvimSend(pane.id, message);
    }

    function fit() {
      if (!pane || !parent.clientWidth || !parent.clientHeight) return; // hidden right now
      pane.fit.fit();
      window.bajen.resize(pane.id, pane.term.cols, pane.term.rows);
    }
    new ResizeObserver(fit).observe(parent);

    async function start(file) {
      wrapEl.classList.remove('view-image', 'view-preview', 'view-diff', 'view-page'); // a terminal must be visible while it starts
      const { term, fit: fitAddon } = makeTerminal({
        // The normal font comes second: it has the icons that Neovim plugins use.
        fontFamily: `"${config.editorFontFamily || config.fontFamily}", "${config.fontFamily}", monospace`,
        fontSize: editorFontSize(),
        lineHeight: config.editorLineHeight || config.lineHeight * 1.05,
        theme: paneTheme(ideTheme),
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

    // "at" is { line, col } to go to, for a search result.
    function open(file, at) {
      current = file;
      const fresh = !pane;
      if (fresh) start(file);
      if (!fresh || at) ask('open', { path: file, line: at && at.line, col: at && at.col });
      if (pane) pane.term.focus();
    }

    // Files from last time, with "first" the one to show. The others wait until you click them.
    function restore(files, first, at) {
      const fresh = !pane;
      current = first;
      if (fresh) start(first);
      ask('add', { paths: files });
      if (!fresh || at) ask('open', { path: first, line: at && at.line, col: at && at.col });
    }

    function onMessage(id, m) {
      if (!pane || id !== pane.id) return;
      if (m.type === 'error') { toast(m.text); return; }
      if (m.type === 'problems') { problems.show(Array.isArray(m.list) ? m.list : []); return; }
      if (m.type === 'saved') { if (onSaved) onSaved(m.failed || ''); return; }
      if (m.type === 'text') {
        text = m;
        if (m.path === shownPath) schedulePreview();
        return;
      }
      untitled = m.untitled || 0;
      window.bajen.setUnsaved(untitled > 0 || (Array.isArray(m.files) && m.files.some((f) => f.modified)));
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
      saveAfter = Date.now() + 3000; // if it ended because everything is shutting down, the files are still remembered
      rest(pane);
      pane.term.dispose();
      pane.el.remove();
      pane = null; current = null; last = null; modified = new Set(); untitled = 0;
      window.bajen.setUnsaved(false);
      syncTabs([], false);
      problems.show([]);
      return true;
    }

    // Switching to BAJEN IDE: everything is saved by now, so this Neovim can end.
    function leave() {
      if (!pane) return;
      const { id } = pane;
      rest(pane);
      pane.term.dispose();
      pane.el.remove();
      pane = null; current = null; last = null; modified = new Set(); untitled = 0;
      window.bajen.close(id);
      window.bajen.setUnsaved(false);
    }

    window.bajen.onNvim(onMessage);
    return {
      setTheme,
      name: 'neovim', autoSave: false, leave, run() {},
      position: () => (last ? { line: last.line, col: last.col } : null),
      open, restore, stopped, showState,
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
      reload: () => ask('reload'),
      unsaved: () => ({ files: [...modified], untitled }),
      // Gives the names that couldn't be saved ('' if all went well). Neovim may be waiting for an answer from you.
      saveAll: () => new Promise((resolve) => {
        const timer = setTimeout(() => onSaved && onSaved("everything: Neovim didn't answer"), 15000);
        onSaved = (failed) => { onSaved = null; clearTimeout(timer); resolve(failed); };
        ask('save');
      }),
      text: (file) => (text.path === file ? text.text : ''),
      setFontSize: (px) => { if (pane) { pane.term.options.fontSize = px; fit(); } },
      focus: () => pane && pane.term.focus(),
      hasFocus: () => parent.contains(document.activeElement),
      get current() { return current; },
    };
  }

  // ---------- BAJEN IDE or Neovim mode ----------
  // The same IDE with two editors: Monaco (codeeditor.js), which works like Cursor, or your own Neovim.
  let editorMode = (remember && ['cursor', 'neovim'].includes(session.editor) && session.editor) || (config.editorMode === 'neovim' ? 'neovim' : 'cursor');
  const editors = {};
  const MODE_NAMES = { cursor: 'BAJEN IDE', neovim: 'Neovim mode' };
  const modeButton = document.getElementById('status-editor');
  function showMode() {
    document.body.classList.toggle('cursor-mode', editorMode === 'cursor');
    const other = editorMode === 'cursor' ? 'neovim' : 'cursor';
    modeButton.textContent = MODE_NAMES[editorMode];
    modeButton.title = `Switch to ${MODE_NAMES[other]} (${other === 'cursor' ? 'Ctrl+Shift+E' : 'Ctrl+Shift+X'})`;
  }
  showMode();
  modeButton.addEventListener('click', () => switchEditor(editorMode === 'cursor' ? 'neovim' : 'cursor'));

  function ensureEditor() {
    if (!editor) {
      if (!editors[editorMode]) editors[editorMode] = editorMode === 'neovim' ? createNeovim() : createCursor();
      editor = editors[editorMode];
    }
    return editor;
  }
  function createCursor() {
    return window.createCodeEditor({
      config, theme: ideTheme, toast, ask: askBox, root: () => ideRoot, shown: () => shownPath, openFile, debug,
      sideFocused: () => split.focused, onSide: (file) => split.has(file),
      fontSize: editorFontSize,
      palette: () => finder.quickOpen('>'), chooseTheme: () => chooseTheme(),
      problems: (list) => problems.show(list),
      gone: (file) => closeFile(file, true),
      addTab: (file) => { if (!openFiles.some((f) => f.path === file) && !split.has(file)) makeFileTab(file, { path: file, kind: 'text', view: 'code' }); },
      textChanged: (file) => { if (file === shownPath) schedulePreview(); },
      changed(file) {
        const f = openFiles.find((o) => o.path === file);
        if (f) f.el.classList.toggle('modified', editor.isModified(file));
        split.changed(file);
        if (file === shownPath) document.getElementById('ed-modified').textContent = editor.isModified(file) ? ' [+]' : '';
      },
      state({ line, col, picked, indent, language }) {
        document.getElementById('ed-position').textContent = `Ln ${line}, Col ${col}${picked ? ` (${picked} selected)` : ''}`;
        document.getElementById('ed-indent').textContent = indent;
        document.getElementById('ed-language').textContent = LANGUAGE_NAMES[language] || (language === 'plaintext' ? 'Plain Text' : language === 'shell' ? 'Shell' : language);
      },
    });
  }

  // Your files, the one you're looking at and the line you're on come along to the other editor.
  let switching = false;
  async function switchEditor(mode) {
    if (mode === editorMode || switching) return;
    switching = true;
    try {
      const { files, untitled } = editor ? editor.unsaved() : { files: [], untitled: 0 };
      if (untitled) { toast('Give the page without a name one first: type :w and a name'); return; }
      if (files.length) {
        if (!editor.autoSave && await askBox(`Save before switching to ${MODE_NAMES[mode]}?`, `Not saved: ${listNames(files)}.`, ['Save and switch', 'Cancel']) !== 0) return;
        const failed = await editor.saveAll();
        if (failed) { toast(`Couldn't save ${failed}`); return; }
      }
      await split.join(split.focused); // Neovim mode has one side: the tabs on the right come along to the left
      if (/side-(debug|tests)/.test(document.body.className)) await showSide('files');
      const texts = openFiles.filter((f) => f.kind === 'text').map((f) => f.path);
      const f = currentFile();
      const at = editor && editor.position();
      const first = f && f.kind === 'text' ? f.path : texts.includes(editor && editor.current) ? editor.current : texts[0];
      const same = editor && first === editor.current;
      if (editor) editor.leave();
      problems.show([]);
      editor = null;
      editorMode = mode;
      showMode();
      ensureEditor();
      if (first) await editor.restore(texts, first, same ? at : null);
      if (shownPath) showFileTab(shownPath);
      if (first) editor.focus();
    } finally { switching = false; }
  }
  async function ideKey(mode) {
    const on = document.body.classList.contains('ide');
    if (on && editorMode === mode) { toggleIde(false); return; }
    await switchEditor(mode);
    if (!on && editorMode === mode) await toggleIde(true);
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
    drawCrumbs();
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
  // Tabs that aren't text: PDF, notebooks (in BAJEN IDE) and databases.
  const pages = window.startPages({
    cursorMode: () => editorMode === 'cursor', editor: () => ensureEditor(), database: () => database, look: () => editor.look(),
    root: () => ideRoot, toast, ask: (...what) => askBox(...what), theme: () => ideTheme,
  });
  const pageOf = pages.kindOf;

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
    drawCrumbs();
    if (!f || isReal(f)) gitView.follow(file); // the Git view shows the project of the file you're looking at
  }

  // The path above the code: app \u203a src \u203a finder.js. Click a part to find it in the explorer.
  const crumbsEl = document.getElementById('breadcrumbs');
  function drawCrumbs(into = crumbsEl, sidePath = null) {
    into.innerHTML = '';
    const f = into === crumbsEl ? currentFile() : sidePath && { path: sidePath };
    if (!f) return;
    if (f.page === 'database') { into.append(`Database \u203a ${f.path.slice(f.path.indexOf('/') + 1)}`); return; }
    const full = f.kind === 'diff' ? `${f.what.repo}/${f.what.file}` : f.path;
    const inside = !!ideRoot && full.startsWith(`${ideRoot}/`);
    const base = inside ? ideRoot : '';
    let path = base;
    const parts = full.slice(base.length + 1).split('/');
    parts.forEach((name, i) => {
      path += `/${name}`;
      const here = path;
      const file = i === parts.length - 1;
      if (i) into.appendChild(Object.assign(document.createElement('span'), { className: 'crumb-gap', textContent: '\u203a' }));
      const b = document.createElement('button');
      b.className = 'crumb';
      if (file) {
        iconFor(b.appendChild(Object.assign(document.createElement('span'), { className: 'ficon' })), name);
      }
      b.append(name);
      b.disabled = !inside;
      if (inside) b.title = 'Show in the explorer';
      b.addEventListener('click', () => reveal(here, !file));
      into.appendChild(b);
    });
  }
  // Opens the folders on the way there and marks it in the explorer.
  async function reveal(path, isDir) {
    if (!ideRoot || !path.startsWith(`${ideRoot}/`)) return;
    await showSide('files');
    openProject(true);
    for (let p = isDir ? path : parentOf(path); p.length > ideRoot.length; p = parentOf(p)) expanded.add(p);
    selectedPath = path;
    await loadTree();
    if (selectedNode) selectedNode.scrollIntoView({ block: 'center' });
  }

  function makeFileTab(file, f) {
    const el = document.createElement('div');
    el.className = 'etab';
    const name = file.split('/').pop();
    el.innerHTML = '<span class="ficon"></span><span class="ename"></span><span class="gmark"></span><button class="eclose" title="Close (:bdelete)">×</button>';
    iconFor(el.querySelector('.ficon'), name);
    el.querySelector('.ename').textContent = name;
    el.title = file;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('eclose')) closeFile(f.path);
      else openFile(f.path, undefined, true);
    });
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); closeFile(f.path); } });
    document.getElementById('editor-tabs').appendChild(el);
    canDrag(el, { tab: f });
    f.el = el;
    openFiles.push(f);
    markTab(f);
    if (!gitOf(file, false).project) marksDue = 0; // it may be in another project
  }

  // "left": in the left side, even if you're in the right one.
  async function openFile(file, at, left = false) {
    if (!left && editorMode === 'cursor' && split.focused && !isImage(file) && !pageOf(file)) {
      const res = await window.bajen.checkFile(file);
      if (res.error) toast(res.error); else await split.open(file, at);
      return;
    }
    const ed = ensureEditor();
    let f = openFiles.find((o) => o.path === file);
    if (!f) {
      if (isImage(file)) {
        f = { path: file, kind: 'image', view: 'image' };
        makeFileTab(file, f);
      } else if (pageOf(file)) {
        f = { path: file, kind: 'page', page: pageOf(file), view: 'page' };
        makeFileTab(file, f);
      } else {
        const res = await window.bajen.checkFile(file);
        if (res.error) { toast(res.error); return; }
        f = { path: file, kind: 'text', view: 'code' };
        makeFileTab(file, f);
        ed.open(file, at);
      }
    } else if (f.kind === 'text') {
      if (at && f.view === 'preview') f.view = 'code'; // the line is in the text
      ed.open(file, at);
    }
    if (!openFiles.includes(f)) return; // Neovim couldn't start
    showFileTab(file);
    if (f.kind === 'text' && f.view !== 'preview') ed.focus(); // it was hidden if you came from a picture or a change
    f.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function closeFile(file, sure = false) {
    const index = openFiles.findIndex((o) => o.path === file);
    if (index === -1) return;
    const closing = openFiles[index];
    if (!sure && closing.kind === 'text' && editor.autoSave && editor.isModified(file)) {
      const ask = `${file.split('/').pop()} couldn't be saved. Close it anyway? Its changes will be lost.`;
      editor.save(file).then((ok) => { if (ok || window.confirm(ask)) closeFile(file, true); });
      return;
    }
    if (!sure && closing.kind === 'text' && !split.has(file) && editor.isModified(file) && !window.confirm(`${file.split('/').pop()} has changes that aren't saved. Close it anyway?`)) return;
    openFiles[index].el.remove();
    openFiles.splice(index, 1);
    const wasCurrent = shownPath === file;
    if (closing.kind === 'text') editor.close(file);
    if (closing.kind === 'page') pages.close(file);
    if (!wasCurrent) return;
    shownPath = null;
    if (openFiles.length) {
      openFile(openFiles[Math.min(index, openFiles.length - 1)].path, undefined, true);
    } else if (split.isOpen) {
      split.join(); // the right side takes over
    } else {
      nothingOpen();
    }
  }

  // ---------- two files side by side, and debugging (BAJEN IDE) ----------
  const debug = window.startDebug({
    toast, root: () => ideRoot, openFile: (file, at) => openFile(file, at), showSide,
    saveAll: () => (editor ? editor.saveAll() : ''),
    // The program gets a terminal tab of its own, so it can ask you things too.
    runInTerminal(run) {
      const old = tabs.find((t) => t.panes.length === 1 && t.pane.run);
      if (document.body.classList.contains('no-panel')) togglePanel();
      newTab({ run });
      if (old) closeTab(old);
      return true;
    },
  });
  const tests = window.startTests({
    iconFor, toast, root: () => ideRoot, openFile: (file, at) => openFile(file, at),
    file: () => (split.focused ? split.shown : shownPath),
    saveAll: async () => (editor && editor.autoSave ? editor.saveAll() : ''),
    debugTest: (test) => debug.runTest(test),
  });
  const split = window.startSplit({
    editor: () => ensureEditor(), iconFor, markTab: (f) => markTab(f), drawCrumbs,
    onLeft: (path) => openFiles.some((f) => f.path === path),
    addLeft: (path) => makeFileTab(path, { path, kind: 'text', view: 'code' }),
    openLeft: (path, at) => openFile(path, at, true),
    async confirmClose(path) {
      if (!editor.isModified(path) || (editor.autoSave && await editor.save(path))) return true;
      return window.confirm(`${path.split('/').pop()} has changes that aren't saved. Close it anyway?`);
    },
    // You moved to the other side: the line at the bottom and the Git view follow.
    changedPlace() {
      const path = split.focused ? split.shown : shownPath;
      if (!path || !editor) return;
      document.getElementById('ed-file').textContent = ideRoot && path.startsWith(`${ideRoot}/`) ? path.slice(ideRoot.length + 1) : path.split('/').pop();
      editor.showState();
      debug.drawView();
      if (split.focused) gitView.follow(path);
    },
  });
  async function openToSide(path) {
    const res = await window.bajen.checkFile(path);
    if (res.error) { toast(res.error); return; }
    ensureEditor();
    if (!shownPath) { await openFile(path, undefined, true); return; } // nothing on the left yet
    await split.open(path);
  }
  // The file you're looking at, on the other side too, at the same line.
  function splitEditor() {
    const f = currentFile();
    if (split.isOpen) { if (split.focused) editor.focusLeft(); else split.open(split.shown); return; }
    if (!f || f.kind !== 'text') { toast('Open a text file first'); return; }
    split.open(f.path, editor.position());
  }
  document.getElementById('act-split').addEventListener('click', () => (split.isOpen ? split.join() : splitEditor()));

  const settings = window.startSettings({
    config, toast,
    choose: { ideTheme: () => chooseTheme(), iconTheme: () => chooseIcons() },
    openConfig: async () => { if (!inIde()) await toggleIde(true); openFile(configFile); },
    changed(name, value) {
      if (name.startsWith('pokemon')) pokemon.dress();
      if (name === 'fontSize') setFontSize(value);
      if (name === 'editorFontSize') setFontSize(fontSize);
      if (!editor || !editor.setOptions) return;
      if (name === 'editorFontFamily') editor.setOptions({ fontFamily: `"${value}", monospace` });
      if (name === 'wordWrap') editor.setOptions({ wordWrap: value ? 'on' : 'off' });
      if (name === 'minimap') editor.setOptions({ minimap: { enabled: value } });
    },
  });

  // ---------- where you were: open files, open folders and panel sizes ----------
  let remembering = false; // not before BAJEN has put back what it remembers
  let saveAfter = 0;
  let saved = '';
  const strings = (list) => (Array.isArray(list) ? list.filter((v) => typeof v === 'string') : []);

  function whereYouAre() {
    const has = (name) => document.body.classList.contains(name);
    const size = (name) => root.getPropertyValue(name);
    const inside = (p) => p.startsWith(`${ideRoot}/`);
    const files = openFiles.filter((f) => isReal(f) && inside(f.path)).slice(0, 50);
    return {
      ide: has('ide'),
      editor: editorMode,
      folder: ideRoot,
      side: (document.querySelector('#side-switch .on') || { dataset: { side: 'files' } }).dataset.side,
      layout: { sidebar: size('--sidebar-w'), panel: size('--panel-h'), preview: size('--preview-w'), pokemon: size('--pokemon-h'), noPokemon: pokemon.folded, noSidebar: has('no-sidebar'), noPanel: has('no-panel') },
      here: ideRoot && {
        files: files.map((f) => ({ path: f.path, view: f.view })),
        shown: files.some((f) => f.path === shownPath) ? shownPath : null,
        expanded: [...expanded].filter(inside).slice(0, 200),
        side: { files: split.files.map((f) => f.path).filter(inside), shown: split.shown },
        stops: debug.saved(ideRoot),
      },
    };
  }
  function savePlace() {
    if (!remember || !remembering || !ideRoot || Date.now() < saveAfter) return;
    const state = whereYouAre();
    const now = JSON.stringify(state);
    if (now === saved) return;
    saved = now;
    session.folders[ideRoot] = state.here;
    window.bajen.saveSession(state);
  }
  setInterval(savePlace, 1000);
  window.addEventListener('pagehide', savePlace);

  // Open the files you had open in this folder, unless you already have some of its files open.
  async function reopenFiles(place) {
    if (openFiles.some((f) => isReal(f) && f.path.startsWith(`${ideRoot}/`))) return;
    const wanted = (Array.isArray(place.files) ? place.files : []).filter((f) => f && typeof f.path === 'string');
    // Neovim mode has one side, so what was on the right opens there too.
    if (editorMode !== 'cursor' && place.side) for (const path of strings(place.side.files)) if (!wanted.some((f) => f.path === path)) wanted.push({ path, view: 'code' });
    const stamps = await window.bajen.folderStamps(wanted.map((f) => f.path)); // null: it's gone
    const texts = [];
    for (const [i, { path, view }] of wanted.entries()) {
      if (stamps[i] === null || openFiles.some((f) => f.path === path)) continue;
      if (isImage(path)) { makeFileTab(path, { path, kind: 'image', view: 'image' }); continue; }
      if (pageOf(path)) { makeFileTab(path, { path, kind: 'page', page: pageOf(path), view: 'page' }); continue; }
      if ((await window.bajen.checkFile(path)).error) continue;
      makeFileTab(path, { path, kind: 'text', view: ['split', 'preview'].includes(view) ? view : 'code' });
      texts.push(path);
    }
    const mine = openFiles.filter((f) => f.path.startsWith(`${ideRoot}/`));
    if (!mine.length) return;
    const right = place.side && editorMode === 'cursor' ? strings(place.side.files).slice(0, 50) : [];
    const shown = (mine.find((f) => f.path === place.shown) || mine[mine.length - 1]).path;
    if (texts.length) await editor.restore(texts, texts.includes(shown) ? shown : texts[0]);
    showFileTab(shown);
    for (const path of right.sort((a, b) => (a === place.side.shown) - (b === place.side.shown))) {
      if (!(await window.bajen.checkFile(path)).error) await split.open(path);
    }
    if (split.isOpen) editor.focusLeft();
  }

  function restoreLayout({ sidebar, panel, preview, pokemon: pokemonHeight, noPokemon, noSidebar, noPanel } = {}) {
    for (const [name, value] of [['--sidebar-w', sidebar], ['--panel-h', panel], ['--preview-w', preview], ['--pokemon-h', pokemonHeight]]) {
      if (/^\d+(\.\d+)?px$/.test(value)) root.setProperty(name, value);
    }
    if (noPokemon) pokemon.fold(true);
    if (noSidebar) toggleSidebar();
    if (noPanel) togglePanel();
  }

  // A light theme needs darker letters than most programs use, so xterm helps those along.
  function colourTerminals() {
    for (const tab of tabs) for (const p of tab.panes) { p.term.options.minimumContrastRatio = theme.light ? 4.5 : 1; p.term.options.theme = theme.terminal; }
  }

  // ---------- choosing a theme, file icons, and getting more ----------
  function useIdeTheme(next) {
    ideTheme = next;
    pokemon.setLight(next.light);
    setActiveLine();
    if (inIde()) { applyTheme(next); colourTerminals(); }
    for (const e of Object.values(editors)) if (e) e.setTheme(next);
    icons.again();
    pages.recolour();
    if (shownPath && wrapEl.matches('.view-split, .view-preview')) renderPreview(); // diagrams have the theme's colours
  }
  async function chooseTheme(first = []) {
    if (!inIde()) await toggleIde(true);
    const before = ideTheme;
    let turn = 0;
    const list = await window.bajen.themesList('themes');
    list.sort((a, b) => first.includes(b.id) - first.includes(a.id));
    finder.choose({
      hint: 'Choose a theme. The arrow keys show it, Enter keeps it, Esc goes back',
      items: [{ name: 'Get more themes online\u2026', more: true }, ...list.map((t) => ({ ...t, right: t.light ? 'light' : '' }))],
      current: first[0] || before.id,
      async show(t) {
        const mine = ++turn;
        if (t.more || t.id === ideTheme.id) return;
        const res = await window.bajen.themesGet(t.id);
        if (mine === turn && res.theme) useIdeTheme(res.theme);
      },
      cancel() { turn++; if (ideTheme !== before) useIdeTheme(before); },
      async pick(t) {
        turn++;
        if (t.more) { if (ideTheme !== before) useIdeTheme(before); getThemes(); return; }
        const res = ideTheme.id === t.id ? { theme: ideTheme } : await window.bajen.themesGet(t.id);
        const saved = res.error ? res : await window.bajen.setSetting('ideTheme', t.id);
        if (saved.error) { toast(saved.error); useIdeTheme(before); return; }
        config.ideTheme = t.id;
        useIdeTheme(res.theme);
        if (config.iconTheme && !!before.light !== !!res.theme.light) useIcons(config.iconTheme); // some have other pictures for light themes
      },
    });
  }
  async function useIcons(id) {
    const res = id ? await window.bajen.themesIcons(id, !!ideTheme.light) : { icons: null };
    if (res.error) toast(`Those icons can't be read: ${res.error}`); else await icons.use(res.icons);
    return !res.error;
  }
  async function chooseIcons(first = []) {
    if (!inIde()) await toggleIde(true);
    const before = config.iconTheme || '';
    let turn = 0;
    let shown = before;
    const show = async (id) => { const mine = ++turn; if (id === shown) return true; const ok = await useIcons(id); if (mine === turn) shown = id; return ok; };
    const list = await window.bajen.themesList('icons');
    list.sort((a, b) => first.includes(b.id) - first.includes(a.id));
    finder.choose({
      hint: 'Choose file icons. The arrow keys show them, Enter keeps them, Esc goes back',
      items: [{ name: 'Get more online\u2026', more: true }, { id: '', name: "BAJEN's own icons", from: 'BAJEN' }, ...list],
      current: first[0] || before,
      show: (t) => { if (!t.more) show(t.id); },
      cancel: () => show(before),
      async pick(t) {
        if (t.more) { show(before); getThemes(); return; }
        if (!await show(t.id)) return;
        const saved = await window.bajen.setSetting('iconTheme', t.id);
        if (saved.error) { toast(saved.error); show(before); } else config.iconTheme = t.id;
      },
    });
  }

  // ---------- Pokémon at the bottom of the explorer ----------
  const pokemon = window.startPokemon({ config, toast, choose: (what) => finder.choose(what) });
  pokemon.setLight(ideTheme.light);
  async function pokemonHere(what) { if (!inIde()) await toggleIde(true); await showSide('files'); await pokemon[what](); }

  // ---------- Live Server ----------
  const liveEl = document.getElementById('status-live');
  async function goLive(path) {
    const inside = ideRoot && path.startsWith(`${ideRoot}/`);
    const res = await window.bajen.liveStart(inside ? ideRoot : parentOf(path), path);
    if (res.error) { toast(`The web server didn't start: ${res.error}`); return; }
    liveEl.hidden = false;
    liveEl.textContent = `Live: ${res.port} ×`;
    toast('Opened in your browser. It reloads when you save');
  }
  async function stopLive() { await window.bajen.liveStop(); liveEl.hidden = true; toast('The web server has stopped'); }
  liveEl.addEventListener('click', stopLive);

  function getThemes() {
    finder.choose({
      hint: 'Search for themes and file icons on open-vsx.org',
      async search(words) {
        const res = await window.bajen.themesSearch(words);
        if (res.error) return res;
        return { items: res.found.map((t) => ({ ...t, from: t.about, right: t.count > 999999 ? `${(t.count / 1e6).toFixed(1)}M downloads` : t.count > 999 ? `${Math.round(t.count / 1000)}k downloads` : `${t.count} downloads` })) };
      },
      async pick(t) {
        toast(`Getting ${t.name}\u2026`);
        const { got, error } = await window.bajen.themesInstall(t.namespace, t.extension);
        if (error) toast(error);
        else if (got.themes.length) chooseTheme(got.themes);
        else chooseIcons(got.icons);
      },
    });
  }

  async function toggleIde(force, startIn) {
    const on = force !== undefined ? force : !document.body.classList.contains('ide');
    document.body.classList.toggle('ide', on);
    applyTheme(on ? ideTheme : normalTheme);
    colourTerminals();
    if (on) {
      // The explorer shows the folder your terminal is in.
      const folder = startIn || (active ? await window.bajen.folder(active.id) : null);
      ensureEditor();
      if (folder && folder !== ideRoot) {
        const place = session.folders[folder];
        savePlace(); // of the folder you're leaving
        saveAfter = Infinity;
        ideRoot = folder;
        expanded.clear();
        if (place) { for (const p of strings(place.expanded)) expanded.add(p); debug.restore(place.stops); }
        openProject(true);
        await loadTree();
        finder.clear(); // the results were from the old folder
        database.clear();
        editor.cd(folder); // so find-files and grep in Neovim look in the same folder
        gitView.follow(folder);
        try { if (place) await reopenFiles(place); } finally { saveAfter = 0; }
      }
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
  // The panel shows the terminal or the Problems list. The terminal keeps its size while it's hidden.
  function showPanel(name) {
    document.body.classList.toggle('panel-problems', name === 'problems');
    for (const b of document.querySelectorAll('#panel-head button')) b.classList.toggle('on', b.dataset.panel === name);
  }
  for (const b of document.querySelectorAll('#panel-head button')) b.addEventListener('click', () => {
    showPanel(b.dataset.panel);
    if (b.dataset.panel === 'terminal' && active) active.term.focus();
  });
  // Ctrl+Shift+M, or the numbers at the bottom: show the Problems list, or go back to what the panel was.
  let panelWasHidden = false;
  function toggleProblems() {
    const hidden = document.body.classList.contains('no-panel');
    if (!hidden && document.body.classList.contains('panel-problems')) {
      showPanel('terminal');
      if (panelWasHidden) togglePanel();
      return;
    }
    panelWasHidden = hidden;
    showPanel('problems');
    if (hidden) togglePanel();
  }
  const problems = window.startProblems({ iconFor, openFile: (file, at) => openFile(file, at), root: () => ideRoot, toggle: toggleProblems });
  document.getElementById('act-sidebar').addEventListener('click', toggleSidebar);
  document.getElementById('act-panel').addEventListener('click', togglePanel);

  // ---------- Markdown: text, split or preview ----------
  const wrapEl = document.getElementById('editor-wrap');
  const previewEl = document.getElementById('preview');
  const isTable = (file) => /\.(csv|tsv)$/i.test(file);
  const hasPreview = (file) => /\.(md|markdown|mdx)$/i.test(file) || isTable(file);
  const currentFile = () => (shownPath ? openFiles.find((o) => o.path === shownPath) : null);
  const inEditorArea = () => document.getElementById('editor-area').contains(document.activeElement);

  const imageEl = document.getElementById('image-img');
  function applyView() {
    const f = currentFile();
    const md = !!(f && f.kind === 'text' && hasPreview(f.path));
    const image = !!(f && f.kind === 'image');
    const diff = !!(f && f.kind === 'diff');
    const page = !!(f && f.kind === 'page');
    const view = image ? 'image' : diff ? 'diff' : page ? 'page' : md ? f.view : 'code';
    document.body.classList.toggle('md-file', md);
    document.body.classList.toggle('image-file', image || diff || page);
    wrapEl.classList.remove('view-code', 'view-split', 'view-preview', 'view-image', 'view-diff', 'view-page');
    wrapEl.classList.add(`view-${view}`);
    for (const b of document.querySelectorAll('#md-views button')) b.classList.toggle('on', b.dataset.view === view);
    if (image) showImage(f.path);
    else if (page) {
      document.getElementById('ed-position').textContent = document.getElementById('ed-indent').textContent = '';
      document.getElementById('ed-language').textContent = { pdf: 'PDF', notebook: 'Notebook', database: 'Database' }[f.page];
      pages.show(f);
    }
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
    if (!f || !hasPreview(f.path) || f.view === 'code') return;
    const scroll = previewEl.scrollTop;
    previewEl.classList.toggle('is-table', isTable(f.path));
    if (isTable(f.path)) window.drawCsv(previewEl, editor.text(f.path), f.path);
    else {
      previewEl.innerHTML = window.renderMarkdown(editor.text(f.path), f.path);
      window.drawDiagrams(previewEl, ideTheme);
    }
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
    const inEditor = !!editor && editor.hasFocus();
    if (inEditor || !editor || !editor.current) { showPanel('terminal'); if (active) active.term.focus(); }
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
  makeResizer('sidebar-resizer', (e) => {
    const left = document.getElementById('sidebar').getBoundingClientRect().left;
    const width = Math.max(160, Math.min(600, e.clientX - left));
    root.setProperty('--sidebar-w', `${width}px`);
  });
  makeResizer('pokemon-resizer', (e) => {
    const bottom = document.getElementById('pokemon').getBoundingClientRect().bottom;
    root.setProperty('--pokemon-h', `${Math.max(90, Math.min(window.innerHeight / 2, bottom - e.clientY - 28))}px`);
  });
  makeResizer('split-resizer', (e) => {
    const rect = document.getElementById('groups').getBoundingClientRect();
    root.setProperty('--split-w', `${Math.max(200, Math.min(rect.width - 200, rect.right - e.clientX))}px`);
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

  // ---------- the command palette (Ctrl+Shift+P): everything BAJEN can do ----------
  function commands() {
    const f = currentFile();
    const list = [
      ['Open a file by name', 'Ctrl+P', () => finder.quickOpen()],
      ['Search in all files', 'Ctrl+Shift+F', () => showSide('search')],
      ['Replace in all files', '', async () => { await showSide('search'); document.getElementById('replace-input').focus(); }],
      ['Save all files', '', async () => {
        if (!unsavedFiles().length) { toast('Everything is already saved'); return; }
        const failed = await editor.saveAll();
        toast(failed ? `Couldn't save ${failed}` : 'Saved');
      }],
      f && ['Close this file', editorMode === 'cursor' ? 'Ctrl+W' : '', () => (split.focused ? split.close(split.shown) : closeFile(f.path))],
      f && isReal(f) && ['Show this file in the explorer', '', () => reveal(f.path)],
      f && isReal(f) && ["Copy this file's path", '', () => { window.bajen.copy(f.path); toast('Path copied'); }],
      f && f.kind === 'text' && hasPreview(f.path) && ['Preview: text only', '', () => setView('code')],
      f && f.kind === 'text' && hasPreview(f.path) && ['Preview: text and preview', '', () => setView('split')],
      f && f.kind === 'text' && hasPreview(f.path) && ['Preview: preview only', 'Ctrl+Shift+V', () => setView('preview')],
      editorMode === 'cursor' && f && f.kind === 'text' && !split.isOpen && ['Two files side by side', 'Ctrl+Shift+D', splitEditor],
      split.isOpen && ['One side again', '', () => split.join()],
      editorMode === 'cursor' && !debug.on && ['Debug: run this Python file', 'F5', () => debug.run()],
      editorMode === 'cursor' && ['Debug: stop at this line, or not', 'F9', debug.toggleHere],
      debug.on && ['Debug: stop the program', 'Shift+F5', () => debug.stop()],
      editorMode === 'cursor' && ['Debug: show variables and stops', '', () => showSide('debug')],
      editorMode === 'cursor' && ['Tests: run all', '', async () => { await showSide('tests'); tests.runAll(); }],
      editorMode === 'cursor' && f && /\.py$/.test(f.path) && ['Tests: run the ones in this file', '', async () => { await showSide('tests'); tests.runFile(); }],
      ['Themes: choose colours', 'Ctrl+K Ctrl+T', () => chooseTheme()],
      ['Themes: choose file icons', '', () => chooseIcons()],
      ['Themes: get more online', '', () => getThemes()],
      ['Pokémon: add one', '', () => pokemonHere('addOne')],
      ['Pokémon: remove one', '', () => pokemonHere('removeOne')],
      ['List of TODOs', '', async () => { await showSide('search'); finder.showTodos(); }],
      f && isReal(f) && /\.html?$/i.test(f.path) && ['Live Server: open this page in the browser', '', () => goLive(f.path)],
      !liveEl.hidden && ['Live Server: stop', '', stopLive],
      ['Database: show databases and tables', '', () => showSide('database')],
      editorMode === 'cursor' && f && f.kind === 'text' && /\.(sql|pgsql)$/i.test(f.path) && ['Database: run this SQL', '', () => database.runText(editor.selection().trim() || editor.text(split.focused ? split.shown : f.path), finder.choose)],
      ['Settings', 'Ctrl+,', () => settings.show()],
      ['New file', '', async () => { await showSide('files'); newItem(false); }],
      ['New folder', '', async () => { await showSide('files'); newItem(true); }],
      ['Show files', '', () => showSide('files')],
      ['Close all folders in the explorer', '', () => { expanded.clear(); loadTree(); }],
      ['Git: show changes, commits and branches', 'Ctrl+Shift+G', () => showSide('git')],
      ['Git: write a commit message', '', async () => { await showSide('git'); gitView.write(); }],
      gitView.next() && [`Git: ${gitView.next().name}`, '', gitView.next().run],
      ['Docker: show containers', '', () => showSide('docker')],
      ['Problems: show errors and warnings', 'Ctrl+Shift+M', () => { if (!document.body.classList.contains('panel-problems') || document.body.classList.contains('no-panel')) toggleProblems(); }],
      ['Show or hide the left panel', 'Ctrl+Shift+B', toggleSidebar],
      ['Show or hide the terminal panel', 'Ctrl+Shift+J', togglePanel],
      ['Switch between editor and terminal', 'Ctrl+`', swapFocus],
      ['Terminal: new tab', 'Ctrl+Shift+T', () => newTab()],
      ['Terminal: split side by side', 'Ctrl+Shift+D', () => splitPane('right')],
      ['Terminal: split one above the other', 'Ctrl+Shift+S', () => splitPane('down')],
      ['Terminal: close this one', 'Ctrl+Shift+W', () => active && closePane(active.pane)],
      ['Bigger text', 'Ctrl++', () => setFontSize(fontSize + 1)],
      ['Smaller text', 'Ctrl+-', () => setFontSize(fontSize - 1)],
      ['Normal text size', 'Ctrl+0', () => setFontSize(config.fontSize)],
      ['New window', 'Ctrl+Shift+N', () => window.bajen.newWindow()],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: find in this file', 'Ctrl+F', () => editor.run('actions.find')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: replace in this file', 'Ctrl+H', () => editor.run('editor.action.startFindReplaceAction')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: go to line', 'Ctrl+G', () => editor.run('editor.action.gotoLine')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: go to function or class', 'Ctrl+Shift+O', () => editor.run('editor.action.quickOutline')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: go to definition', 'F12', () => editor.run('editor.action.revealDefinition')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: rename everywhere', 'F2', () => editor.run('editor.action.rename')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: tidy up the code (format)', 'Ctrl+Shift+I', () => editor.run('editor.action.formatDocument')],
      editorMode === 'cursor' && f && f.kind === 'text' && ['Editor: turn lines into comments', "Ctrl+'", () => editor.run('editor.action.commentLine')],
      editorMode === 'cursor' ? ['Switch to Neovim mode', 'Ctrl+Shift+X', () => switchEditor('neovim')] : ['Switch to BAJEN IDE', 'Ctrl+Shift+E', () => switchEditor('cursor')],
      [editorMode === 'cursor' ? 'Leave BAJEN IDE' : 'Leave Neovim mode', editorMode === 'cursor' ? 'Ctrl+Shift+E' : 'Ctrl+Shift+X', () => toggleIde(false)],
      ['Close BAJEN', '', () => window.bajen.closeWindow()],
    ];
    return list.filter(Boolean).map(([name, keys, run]) => ({ name, keys, run }));
  }

  // ---------- drag and drop pictures (PNG and JPEG) ----------
  // Drop a picture on a terminal: its path is typed in there, ready for a command (like kitty does).
  // Drop it on the editor in BAJEN IDE: it opens in the picture viewer.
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
  // If BAJEN was in BAJEN IDE when you closed it, it opens there again, in the same folder.
  const lastFolder = reopen && session.ide && typeof session.folder === 'string' && !testIde
    && (await window.bajen.folderStamps([session.folder]))[0] !== null ? session.folder : null;
  firstFolder = lastFolder;
  const first = newTab({ showLogo: true });
  firstFolder = null;
  const firstId = first.id;
  // Start split if asked: "bajen --split" (or "--split down"), or "split" in config.json.
  // The launch option wins over the setting; "off" means no split.
  const startSplit = new URLSearchParams(location.search).get('split') || config.split || 'off';
  if (startSplit === 'right' || startSplit === 'down') splitPane(startSplit);

  if (remember) restoreLayout(session.layout);
  if (lastFolder) {
    await toggleIde(true, lastFolder);
    if (['search', 'git', 'docker', 'database', ...(editorMode === 'cursor' ? ['debug', 'tests'] : [])].includes(session.side) && !document.body.classList.contains('no-sidebar')) {
      await showSide(session.side);
      if (editor.current) editor.focus();
    }
  }
  remembering = true;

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
      // "side:search|files" clicks those icons at the far left, one after the other.
      else if (testAction.startsWith('side:')) {
        testAction.slice(5).split('|').forEach((name, i) => setTimeout(() => document.querySelector(`#side-switch [data-side="${name}"]`).click(), 1000 * i));
      }
      // "find:text" searches and opens the first result, "quick:name" opens a file with Ctrl+P's box (add "?" to
      // only look), "trash:name" deletes a file in the explorer without asking.
      else if (/^(find|quick):/.test(testAction)) {
        const [, what, text, look] = testAction.match(/^(find|quick):(.*?)(\?)?$/);
        const box = document.getElementById(what === 'find' ? 'search-input' : 'quick-input');
        window.dispatchEvent(new KeyboardEvent('keydown', what === 'find' ? { key: 'F', ctrlKey: true, shiftKey: true } : { key: 'p', ctrlKey: true }));
        setTimeout(() => { box.value = text; box.dispatchEvent(new Event('input')); }, 1000);
        if (!look) setTimeout(() => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })), 2500);
      }
      // "tree:a|#side-collapse" clicks the explorer row called a, then the button with that id.
      else if (testAction.startsWith('tree:')) {
        testAction.slice(5).split('|').forEach((name, i) => setTimeout(() => {
          const el = name.startsWith('#') ? document.querySelector(name)
            : [...treeEl.querySelectorAll('.node')].find((r) => r.bajenNode && r.bajenNode.entry.name === name);
          if (el) el.click(); else console.log(`nothing called ${name} in the explorer`);
        }, 700 * i));
      }
      else if (testAction.startsWith('trash:')) {
        window.confirm = (text) => { console.log(text); return true; };
        const row = [...treeEl.querySelectorAll('.node')].find((r) => r.bajenNode && r.bajenNode.entry.name === testAction.slice(6));
        if (row) trashItem(row.bajenNode); else console.log('no such file in the explorer');
      }
      else if (testAction === 'leave-ide') toggleIde(false);
      // "problems" shows the Problems list, "problems:text" then clicks the one that starts with that text.
      else if (testAction === 'problems' || testAction.startsWith('problems:')) {
        toggleProblems();
        const text = testAction.slice(9);
        if (text) setTimeout(() => { // the language servers need a moment
          const row = [...document.querySelectorAll('.problem')].find((r) => r.querySelector('.problem-text').textContent.startsWith(text));
          if (row) row.click(); else console.log(`no problem called ${text}`);
        }, 5000);
      }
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
