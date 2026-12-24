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
