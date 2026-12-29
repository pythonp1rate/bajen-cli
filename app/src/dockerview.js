// BAJEN: the Docker view in the side panel. Your containers, grouped by docker compose project,
// with buttons to start, stop, restart and read the logs. docker.js does the talking to Docker.

window.startDockerView = function ({ toast, showLogs }) {
  const view = document.getElementById('docker-view');
  const badge = document.getElementById('docker-count');
  const summary = document.getElementById('docker-summary');
  const closed = new Set();  // projects you've folded
  const busy = new Map();    // container id -> "starting…" while Docker works on it
  let list = [];
  let shown = '';            // what's on screen, to redraw only when something changed
  let visible = false;
  let turn = 0;              // newer requests win over older, slower ones

  const DOING = { start: 'starting…', stop: 'stopping…', restart: 'restarting…' };
  const isOff = (c) => ['exited', 'created', 'dead'].includes(c.state);
  const stateName = (c) => (isOff(c) ? 'stopped' : c.state);

  // All text goes in as plain text, never as HTML.
  function add(into, tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    into.appendChild(el);
    return el;
  }

  function button(into, icon, label, run) {
    const el = add(into, 'button', 'mini-button', icon);
    el.title = label;
    el.setAttribute('aria-label', label);
    el.addEventListener('click', run);
    return el;
  }

  function containerRow(c) {
    const off = isOff(c);
    const name = c.service || c.name;
    const doing = busy.get(c.id);
    const el = add(view, 'div', `node container ${off ? 'is-off' : 'is-on'}`, '');
    el.title = [c.name, `Image: ${c.image}`, c.status, c.ports && `Ports: ${c.ports}`].filter(Boolean).join('\n');
    add(el, 'span', 'ring', off ? '○' : '●'); // the shape tells them apart, not only the colour
    add(el, 'span', 'fname', name);
    add(el, 'span', 'right', doing || stateName(c));
    const buttons = [];
    if (off) buttons.push(button(el, '\uf04b', `Start ${name}`, () => act('start', c)));
    else {
      buttons.push(button(el, '\uf04d', `Stop ${name}`, () => act('stop', c)));
      buttons.push(button(el, '\uf021', `Restart ${name}`, () => act('restart', c)));
    }
    for (const b of buttons) b.disabled = !!doing;
    button(el, '\uf15c', `Logs of ${name}`, () => showLogs({ id: c.id, name }));
  }

  function group(name, containers) {
    const open = !closed.has(name);
    const el = add(view, 'div', `node section${open ? ' open' : ''}`, '');
    add(el, 'span', 'chev', '\u203a');
    add(el, 'span', 'fname', (name || 'other containers').toUpperCase());
    add(el, 'span', 'right count', `${containers.filter((c) => !isOff(c)).length}/${containers.length}`).title = 'running / all';
    el.addEventListener('click', () => {
      if (!closed.delete(name)) closed.add(name);
      draw();
    });
    if (open) containers.forEach(containerRow);
  }

  function draw() {
    const scroll = view.scrollTop;
    view.innerHTML = '';
    if (!list.length) add(view, 'div', 'node note', 'No containers yet');
    const groups = new Map();
    for (const c of list) groups.set(c.project, [...(groups.get(c.project) || []), c]);
    // Projects A to Z, containers without a project last.
    const names = [...groups.keys()].sort((a, b) => (!a) - (!b) || a.localeCompare(b));
    for (const name of names) group(name, groups.get(name).sort((a, b) => (a.service || a.name).localeCompare(b.service || b.name)));
    view.scrollTop = scroll;
  }

  async function refresh() {
    const mine = ++turn;
    const res = await window.bajen.dockerList();
    if (mine !== turn) return;
    const now = JSON.stringify(res);
    if (now === shown) return;
    shown = now;
    list = res.list || [];
    const on = list.filter((c) => !isOff(c)).length;
    badge.textContent = on ? String(on) : '';
    summary.textContent = res.error ? '' : `${on} running`;
    if (res.error) {
      view.innerHTML = '';
      add(view, 'div', 'node note', res.error);
      if (res.error === "Docker isn't running") add(view, 'div', 'node note', 'Start it with: sudo systemctl start docker');
      return;
    }
    draw();
  }

  async function act(action, c) {
    if (busy.has(c.id)) return;
    busy.set(c.id, DOING[action]);
    draw();
    const res = await window.bajen.dockerAct(action, c.id);
    busy.delete(c.id);
    if (res.error) toast(res.error);
    shown = '';
    await refresh();
  }

  document.getElementById('docker-refresh').addEventListener('click', () => { shown = ''; refresh(); });

  // Keep up with containers started or stopped anywhere, while the view is showing.
  let asking = false;
  setInterval(async () => {
    if (!visible || asking || document.hidden || !view.offsetParent) return;
    asking = true;
    try { await refresh(); } finally { asking = false; }
  }, 3000);

  return {
    show() { visible = true; return refresh(); },
    hide() { visible = false; },
  };
};
