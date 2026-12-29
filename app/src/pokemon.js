// BAJEN: the Pokémon at the bottom of the explorer. They look and move like in the extension "VS Code Pokémon" by
// Jakob Hoeg: same speed, sizes, backgrounds and hearts. The pictures are read from that extension in your Cursor or
// VS Code (themes.js finds them). BAJEN has none of its own, since they belong to The Pokémon Company.

window.startPokemon = function ({ config, toast, choose }) {
  const box = document.getElementById('pokemon');
  const place = document.getElementById('pokemon-place');
  const front = document.getElementById('pokemon-front');
  const toggle = document.getElementById('pokemon-toggle');
  const SIZES = { nano: 1, small: 1.5, medium: 2, large: 2.5 };
  const SPEED = { nano: 0.5, small: 0.75, medium: 1, large: 1.25 };
  const FLOOR = { // how high up the ground is in each background
    forest: { nano: 23, small: 30, medium: 40, large: 65 },
    castle: { nano: 45, small: 60, medium: 80, large: 120 },
    beach: { nano: 45, small: 60, medium: 80, large: 120 },
  };
  const NEXT = { idle: ['left', 'right'], left: ['idle', 'right'], right: ['idle', 'left'] };
  const MOST = 20;
  const SHINY = 8192; // one in this many is shiny
  let found = null; // { media, list: [{ name, root, shiny, pixels, left }] }
  let here = [];
  let light = false;

  const size = () => (SIZES[config.pokemonSize] ? config.pokemonSize : 'medium');
  const ground = () => (FLOOR[config.pokemonTheme || 'forest'] || {})[size()] || 0;
  const title = (name) => name.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const wanted = () => (Array.isArray(config.pokemon) ? config.pokemon : []);
  const oneOf = (list) => list[Math.floor(Math.random() * list.length)];

  function dress() {
    if (!found) return;
    const theme = config.pokemonTheme || 'forest';
    const picture = (part) => (FLOOR[theme] ? `url("${found.media}/backgrounds/${theme}/${part}-${light ? 'light' : 'dark'}-${size()}.png")` : '');
    place.style.backgroundImage = picture('background');
    front.style.backgroundImage = picture('foreground');
    for (const p of here) { measure(p); put(p); }
  }

  // ---------- one Pokémon ----------
  function measure(p) { p.width = p.kind.pixels * SIZES[size()]; p.el.style.width = p.el.style.height = `${p.width}px`; }
  function put(p) {
    p.el.style.left = `${p.x}px`;
    p.el.style.bottom = `${ground()}px`;
    p.bubble.style.width = `${15 * SIZES[size()]}px`;
    p.bubble.style.left = `${p.x + (p.kind.pixels > 32 ? 15 * SIZES[size()] : 0)}px`;
    p.bubble.style.bottom = `${ground() + p.width}px`;
  }
  function look(p, what, way) {
    const own = p.kind.left && what === 'walk' && way < 0; // a few have pictures of their own for walking left
    const src = `${p.kind.root}/${p.shiny ? 'shiny' : 'default'}_${own ? 'walk_left' : what}_8fps.gif`;
    if (p.src !== src) { p.src = src; p.el.src = src; }
    if (way) p.el.style.transform = `scaleX(${way < 0 && !p.kind.left ? -1 : 1})`;
  }
  function say(p, picture, time) {
    p.bubble.src = `${found.media}/${picture}.png`;
    p.bubble.style.display = 'block';
    clearTimeout(p.quiet);
    p.quiet = setTimeout(() => { p.bubble.style.display = 'none'; }, time);
  }
  function go(p, state) { p.state = state; p.count = 0; }

  function step(p, most) {
    const end = Math.max(0, place.clientWidth - p.width);
    if (p.x > end) { p.x = end; put(p); } // the panel has become narrower
    if (p.greeting > 0) { p.greeting--; look(p, 'idle', 0); return; }
    if (p.state === 'idle') {
      look(p, 'idle', 1);
      if (++p.count > 50) go(p, oneOf(NEXT.idle));
      return;
    }
    const way = p.state === 'left' ? -1 : 1;
    look(p, 'walk', way);
    p.x += way * p.speed * SPEED[size()];
    if (Math.random() < 0.01 || (way < 0 ? p.x <= 0 : p.x >= most - p.width)) go(p, oneOf(NEXT[p.state]));
    p.x = Math.max(0, Math.min(p.x, end));
    put(p);
  }
  // Two who meet become friends, with a heart over each.
  function meet() {
    for (const a of here) for (const b of here) {
      if (a === b || a.friend || b.friend || b.x <= a.x || b.x >= a.x + a.width) continue;
      a.friend = b;
      b.friend = a;
      say(a, 'heart', 2000);
      say(b, 'heart', 2000);
    }
  }
  setInterval(() => {
    if (document.hidden || !place.offsetWidth || !here.length) return;
    meet();
    for (const p of here) step(p, place.clientWidth * 0.95);
  }, 100);

  // ---------- coming and going, in a Poké Ball ----------
  function ball(x, how) {
    const el = document.createElement('div');
    el.className = `poke-ball ${how}`;
    el.style.backgroundImage = `url("${found.media}/pokeball_sprite_sheet.png")`;
    el.style.left = `${x}px`;
    el.style.bottom = `${ground()}px`;
    el.addEventListener('animationend', () => el.remove());
    place.appendChild(el);
  }
  function enter(entry) {
    const [name, shiny] = entry.split(':');
    const kind = found.list.find((k) => k.name === name);
    if (!kind) return;
    const el = document.createElement('img');
    el.className = 'poke';
    el.alt = title(name);
    el.draggable = false;
    const bubble = document.createElement('img');
    bubble.className = 'poke-bubble';
    bubble.alt = '';
    const p = { entry, kind, shiny: !!shiny && kind.shiny, el, bubble, x: Math.floor(Math.random() * (place.clientWidth || 200) * 0.7), speed: 3 * (0.7 + Math.random() * 0.6), greeting: 0 };
    go(p, 'idle');
    measure(p);
    put(p);
    look(p, 'idle', 1);
    el.addEventListener('mouseenter', () => { if (p.greeting) return; p.greeting = 15; say(p, 'happy', 3000); });
    place.append(el, bubble);
    ball(p.x, 'open');
    el.classList.add('coming');
    el.addEventListener('animationend', () => el.classList.remove('coming'), { once: true });
    here.push(p);
  }
  function leave(p) {
    here = here.filter((o) => o !== p);
    for (const o of here) if (o.friend === p) o.friend = null;
    clearTimeout(p.quiet);
    p.bubble.remove();
    p.el.classList.remove('coming');
    p.el.classList.add('going');
    setTimeout(() => p.el.remove(), 220);
    ball(p.x, 'close');
  }

  // ---------- choosing ----------
  async function keep(list) {
    const saved = await window.bajen.setSetting('pokemon', list);
    if (saved.error) { toast(saved.error); return false; }
    config.pokemon = list;
    return true;
  }
  async function ready() {
    await loaded;
    if (!found) toast('The pictures come from the extension "VS Code Pokémon". Install it in Cursor first, then open BAJEN again');
    else fold(false);
    return !!found;
  }
  async function add(name) {
    if (wanted().length >= MOST) { toast(`There's room for ${MOST}. Remove one first`); return; }
    const entry = Math.floor(Math.random() * SHINY) === 0 ? `${name}:shiny` : name;
    if (await keep([...wanted(), entry])) enter(entry);
  }
  async function addOne() {
    if (!await ready()) return;
    choose({
      hint: 'Which Pokémon should come?',
      items: [{ id: '', name: 'Surprise me' }, ...found.list.map((k) => ({ id: k.name, name: title(k.name), from: k.gen }))],
      pick: (t) => add(t.id || oneOf(found.list).name),
    });
  }
  async function removeOne() {
    if (!await ready()) return;
    if (!wanted().length) { toast('Nobody is here'); return; }
    choose({
      hint: 'Who should go?',
      items: [...wanted().map((entry, i) => ({ id: i, name: title(entry.split(':')[0]) })), { id: -1, name: 'Everyone' }],
      async pick(t) {
        const entry = wanted()[t.id];
        if (!await keep(t.id < 0 ? [] : wanted().filter((_, i) => i !== t.id))) return;
        if (t.id < 0) [...here].forEach(leave);
        else { const p = here.find((o) => o.entry === entry); if (p) leave(p); }
      },
    });
  }

  function fold(on) { box.classList.toggle('folded', on); toggle.setAttribute('aria-expanded', String(!on)); }
  toggle.addEventListener('click', () => fold(!box.classList.contains('folded')));
  document.getElementById('pokemon-add').addEventListener('click', addOne);
  document.getElementById('pokemon-remove').addEventListener('click', removeOne);

  const loaded = window.bajen.pokemon().then((res) => {
    if (!res) return;
    found = res;
    box.hidden = false;
    dress();
    wanted().slice(0, MOST).forEach(enter);
  }).catch((err) => console.error(`bajen: the Pokémon couldn't start: ${err.message}`));

  return { addOne, removeOne, dress, fold, get folded() { return box.classList.contains('folded'); }, setLight(on) { light = !!on; dress(); } };
};
