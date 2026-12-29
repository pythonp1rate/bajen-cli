// Turns Markdown into HTML for the preview. DOMPurify strips anything that could run code
// (scripts, onclick=..., javascript: links), so a Markdown file can never do anything but show itself.
// Pictures and links with a relative path are pointed at the file's own folder.
window.renderMarkdown = function (text, file) {
  const folder = 'file://' + file.slice(0, file.lastIndexOf('/') + 1);
  const html = window.marked.parse(text, { gfm: true, breaks: false });
  const clean = window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  const box = document.createElement('div');
  box.innerHTML = clean;
  for (const el of box.querySelectorAll('img[src], a[href]')) {
    const attr = el.tagName === 'IMG' ? 'src' : 'href';
    const value = el.getAttribute(attr);
    if (!value || /^([a-z]+:|#|\/)/i.test(value)) continue;
    el.setAttribute(attr, new URL(value, folder).href);
  }
  return box.innerHTML;
};

// Diagrams: ```mermaid blocks become pictures. Mermaid is big, so it's only loaded when a file has one. It runs in its
// strict mode (no code and no links from the diagram), and what it draws is kept until the text changes.
(function () {
  let loading = null;
  let number = 0;
  const drawn = new Map(); // theme + text -> svg
  function load() {
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const { define } = window; // Monaco's loader would grab it otherwise
        window.define = undefined;
        const done = (then) => () => { window.define = define; then(); };
        document.head.appendChild(Object.assign(document.createElement('script'), { src: '../node_modules/mermaid/dist/mermaid.min.js', onload: done(() => resolve(window.mermaid)), onerror: done(() => reject(new Error('Mermaid is missing: run "npm install" in the app folder'))) }));
      });
    }
    return loading;
  }
  let queue = Promise.resolve(); // it can only draw one at a time
  window.drawDiagrams = function (into, theme) {
    for (const code of into.querySelectorAll('pre > code.language-mermaid')) {
      const pre = code.parentElement;
      const text = code.textContent;
      const key = `${theme.window.skyTop}${theme.terminal.foreground}\n${text}`;
      const box = Object.assign(document.createElement('div'), { className: 'diagram' });
      const show = (svg) => { box.innerHTML = svg; pre.replaceWith(box); };
      if (drawn.has(key)) { show(drawn.get(key)); continue; }
      queue = queue.then(async () => {
        if (!into.contains(pre)) return; // you've typed more meanwhile
        const id = `diagram-${++number}`;
        try {
          const mermaid = await load();
          const [fg, bg, accent] = [theme.terminal.foreground, theme.window.skyTop, theme.accent];
          mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', suppressErrorRendering: true, fontFamily: getComputedStyle(document.body).fontFamily,
            themeVariables: { darkMode: !theme.light, background: bg, primaryColor: theme.window.skyBottom, primaryTextColor: fg, primaryBorderColor: accent, secondaryColor: bg, tertiaryColor: bg, lineColor: fg, textColor: fg, noteBkgColor: bg, noteTextColor: fg, noteBorderColor: accent } });
          const { svg } = await mermaid.render(id, text);
          if (drawn.size > 200) drawn.clear();
          drawn.set(key, svg);
          if (into.contains(pre)) show(svg);
        } catch (err) {
          const left = document.getElementById(`d${id}`);
          if (left) left.remove();
          if (into.contains(pre)) pre.after(Object.assign(document.createElement('div'), { className: 'diagram-error', textContent: `This diagram can't be drawn: ${String(err.message || err).split('\n')[0]}` }));
        }
      });
    }
  };
}());
