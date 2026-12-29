// Small hover labels like Cursor's, for everything with a title="..." in the window.
// While the mouse is on it the title is taken off, so the system's own big label never shows; it's put back after.
(() => {
  const tipEl = Object.assign(document.createElement('div'), { id: 'tip' });
  document.body.appendChild(tipEl);
  let timer = null;
  let over = null;    // the element the label belongs to
  let taken = [];     // [element, title] of it and everything around it
  let mouseX = 0;

  function hide() { clearTimeout(timer); tipEl.classList.remove('show'); }

  function leave() {
    hide();
    for (const [el, title] of taken) if (!el.hasAttribute('title')) el.setAttribute('title', title);
    taken = [];
    over = null;
  }

  function show() {
    if (!over || !over.isConnected) return;
    const box = over.getBoundingClientRect();
    const text = taken[0][1];
    if (!box.width || !text) return;
    tipEl.textContent = text;
    tipEl.style.left = '0px'; // so it's measured at its full width
    tipEl.classList.add('show');
    const { offsetWidth: w, offsetHeight: h } = tipEl;
    // Centred on a button; by the mouse on something wide, like a file in the list.
    const left = box.width > 80 ? mouseX : box.left + (box.width - w) / 2;
    const below = box.bottom + 3;
    tipEl.style.left = `${Math.max(4, Math.min(left, window.innerWidth - w - 4))}px`;
    tipEl.style.top = `${Math.max(4, below + h > window.innerHeight - 4 ? box.top - h - 3 : below)}px`;
  }

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    // The app gave it a new title meanwhile (the Git view does when it updates): take that one too.
    for (const it of taken) if (it[0].hasAttribute('title')) { it[1] = it[0].title; it[0].removeAttribute('title'); }
  }, true);
  document.addEventListener('mouseover', (e) => {
    mouseX = e.clientX;
    if (over && over.isConnected && over.contains(e.target)) {
      const inner = e.target.closest('[title]');
      if (!inner || !over.contains(inner)) return; // still on the same thing
    }
    leave();
    for (let el = e.target.closest('[title]'); el; el = el.parentElement && el.parentElement.closest('[title]')) {
      taken.push([el, el.title]);
    }
    if (!taken.length) return;
    for (const [el] of taken) el.removeAttribute('title');
    over = taken[0][0];
    timer = setTimeout(show, 500);
  }, true);
  document.documentElement.addEventListener('mouseleave', leave);
  window.addEventListener('blur', hide);
  for (const what of ['mousedown', 'wheel', 'keydown']) window.addEventListener(what, hide, { capture: true, passive: true });
})();
