// BAJEN's code editor: CodeMirror with Neovim-style keys (normal / insert / visual mode, :w, :q),
// coloured code, line numbers relative to the cursor, and the Snow Day colours.
// This file is bundled into src/editor.bundle.js with "npm run build-editor".

import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, rectangularSelection, crosshairCursor, highlightSpecialChars,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, foldGutter,
  foldKeymap, StreamLanguage, indentUnit,
} from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { vim, Vim, getCM } from '@replit/codemirror-vim';

import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { markdown } from '@codemirror/lang-markdown';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { go } from '@codemirror/legacy-modes/mode/go';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

// ---------- languages, picked by file name ----------

function languageFor(file) {
  const name = file.split('/').pop().toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() : '';
  switch (ext) {
    case 'js': case 'mjs': case 'cjs': return { name: 'javascript', ext: javascript() };
    case 'jsx': return { name: 'javascript', ext: javascript({ jsx: true }) };
    case 'ts': case 'mts': return { name: 'typescript', ext: javascript({ typescript: true }) };
    case 'tsx': return { name: 'typescript', ext: javascript({ typescript: true, jsx: true }) };
    case 'py': return { name: 'python', ext: python() };
    case 'json': case 'jsonc': return { name: 'json', ext: json() };
    case 'css': case 'scss': return { name: 'css', ext: css() };
    case 'html': case 'htm': return { name: 'html', ext: html() };
    case 'md': case 'markdown': return { name: 'markdown', ext: markdown() };
    case 'lua': return { name: 'lua', ext: StreamLanguage.define(lua) };
    case 'sh': case 'bash': case 'zsh': case 'fish': return { name: 'shell', ext: StreamLanguage.define(shell) };
    case 'toml': return { name: 'toml', ext: StreamLanguage.define(toml) };
    case 'yml': case 'yaml': return { name: 'yaml', ext: StreamLanguage.define(yaml) };
    case 'rs': return { name: 'rust', ext: StreamLanguage.define(rust) };
    case 'go': return { name: 'go', ext: StreamLanguage.define(go) };
    default:
      if (['.bashrc', '.zshrc', '.profile'].includes(name)) return { name: 'shell', ext: StreamLanguage.define(shell) };
      return { name: ext || 'text', ext: [] };
  }
}

// ---------- the look ----------

// Every colour comes from the BAJEN theme (its accent and its 16 terminal colours), so the editor
// always matches whichever theme you pick. Calm on purpose, like Cursor: few colours, soft cursor.
function alpha(hex, a) {
  const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function makeTheme(c) {
  const p = c.palette || {};
  const fg = c.foreground;
  const look = EditorView.theme({
    '&': { color: fg, backgroundColor: 'transparent', height: '100%' },
    '.cm-scroller': { fontFamily: c.fontFamily, lineHeight: '1.6' },
    '.cm-content': { caretColor: fg, padding: '10px 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: fg, borderLeftWidth: '2px' },
    // The block cursor of the Neovim keys (NORMAL mode), kept soft.
    '.cm-fat-cursor': { background: `${alpha(fg, 0.55)} !important`, color: 'inherit !important' },
    '&:not(.cm-focused) .cm-fat-cursor': { background: 'none !important', outline: `1px solid ${alpha(fg, 0.4)}` },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: c.selection },
    '.cm-activeLine': { backgroundColor: alpha(fg, 0.035) },
    '.cm-gutters': { backgroundColor: 'transparent', color: alpha(fg, 0.3), border: 'none', paddingLeft: '8px' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: alpha(fg, 0.85) },
    '.cm-lineNumbers .cm-gutterElement': { minWidth: '3ch', padding: '0 14px 0 4px' },
    '.cm-foldGutter .cm-gutterElement': { color: alpha(fg, 0.35), padding: '0 4px' },
    '.cm-matchingBracket': { backgroundColor: alpha(fg, 0.12), outline: `1px solid ${alpha(fg, 0.25)}` },
    '.cm-selectionMatch': { backgroundColor: alpha(fg, 0.08) },
    '.cm-searchMatch': { backgroundColor: alpha(c.accent, 0.25) },
    '.cm-panels': { backgroundColor: c.surface, color: fg, borderTop: `1px solid ${c.border}` },
    '.cm-panels input, .cm-panels button': { fontFamily: c.fontFamily },
    '.cm-vim-panel': { padding: '4px 12px', fontFamily: c.fontFamily },
    '.cm-vim-panel input': { color: fg, fontFamily: c.fontFamily },
    '.cm-tooltip': { backgroundColor: c.surface, border: `1px solid ${c.border}`, borderRadius: '8px', color: fg },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: alpha(c.accent, 0.25), color: fg },
  }, { dark: true });

  const colours = HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: p.magenta },
    { tag: [t.string, t.special(t.string), t.regexp], color: p.green },
    { tag: [t.number, t.bool, t.null, t.atom], color: p.yellow },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: alpha(fg, 0.42), fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: p.blue },
    { tag: [t.definition(t.function(t.variableName))], color: p.blue },
    { tag: [t.typeName, t.className, t.namespace], color: p.cyan },
    { tag: [t.propertyName, t.attributeName], color: alpha(fg, 0.85) },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: alpha(fg, 0.6) },
    { tag: [t.tagName], color: p.red },
    { tag: [t.heading], color: fg, fontWeight: '700' },
    { tag: [t.link, t.url], color: p.blue, textDecoration: 'underline' },
    { tag: [t.emphasis], fontStyle: 'italic' },
    { tag: [t.strong], fontWeight: '700' },
    { tag: [t.variableName, t.self], color: fg },
    { tag: [t.invalid], color: p.red },
  ]);
  return [look, syntaxHighlighting(colours)];
}

// Line numbers counted from the cursor, like Neovim's "relativenumber" (the cursor line shows its real number).
function relativeNumbers() {
  return lineNumbers({
    formatNumber: (n, state) => {
      const current = state.doc.lineAt(state.selection.main.head).number;
      return n === current ? String(n) : String(Math.abs(current - n));
    },
  });
}

// ---------- the editor ----------

// Makes one editor in "parent". Each open file keeps its own state (text, cursor, undo history).
export function createEditor(parent, options) {
  const { colours, vimKeys = true, relative = true, tabSize = 4, onSave, onClose, onChange, onMode, onCursor, onText } = options;
  const theme = makeTheme(colours);
  const files = new Map(); // path -> { state, saved }
  let current = null;
  const fontSize = new Compartment();

  function extensionsFor(file) {
    const lang = languageFor(file);
    return [
      vimKeys ? vim() : [],
      relative ? relativeNumbers() : lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      indentUnit.of(' '.repeat(tabSize)),
      EditorState.tabSize.of(tabSize),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      keymap.of([
        { key: 'Mod-s', run: () => { save(); return true; } },
        indentWithTab,
        ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap,
      ]),
      lang.ext,
      theme,
      fontSize.of(EditorView.theme({ '.cm-scroller': { fontSize: `${colours.fontSize}px` } })),
      EditorView.updateListener.of((u) => {
        if (!current) return;
        if (u.docChanged) {
          const f = files.get(current);
          onChange && onChange(current, u.state.doc.toString() !== f.saved);
          onText && onText(current);
        }
        if (u.selectionSet || u.docChanged) reportCursor(u.state);
      }),
    ];
  }

  const view = new EditorView({ parent, state: EditorState.create({ doc: '' }) });

  function reportCursor(state) {
    if (!onCursor) return;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    onCursor({ line: line.number, col: head - line.from + 1, lines: state.doc.lines, language: current ? languageFor(current).name : '' });
  }

  function hookVimMode() {
    if (!vimKeys) { onMode && onMode('INSERT'); return; }
    const cm = getCM(view);
    if (!cm || cm.__bajenHooked) return;
    cm.__bajenHooked = true;
    cm.on('vim-mode-change', (e) => {
      const name = e.mode === 'visual' ? (e.subMode === 'linewise' ? 'V-LINE' : e.subMode === 'blockwise' ? 'V-BLOCK' : 'VISUAL')
        : e.mode === 'replace' ? 'REPLACE' : e.mode.toUpperCase();
      onMode && onMode(name);
    });
    onMode && onMode('NORMAL');
  }

  function open(file, text) {
    if (current && files.has(current)) files.get(current).state = view.state;
    if (!files.has(file)) {
      files.set(file, { state: EditorState.create({ doc: text, extensions: extensionsFor(file) }), saved: text });
    }
    current = file;
    view.setState(files.get(file).state);
    hookVimMode();
    reportCursor(view.state);
    view.focus();
  }

  async function save() {
    if (!current) return;
    const text = view.state.doc.toString();
    const ok = await onSave(current, text);
    if (ok) {
      files.get(current).saved = text;
      onChange && onChange(current, false);
    }
  }

  function close(file) {
    files.delete(file);
    if (current === file) current = null;
  }

  function isModified(file) {
    const f = files.get(file);
    if (!f) return false;
    const text = file === current ? view.state.doc.toString() : f.state.doc.toString();
    return text !== f.saved;
  }

  // A file was renamed in the explorer: keep its text, cursor and undo history under the new name.
  function renamePath(from, to) {
    for (const [file, data] of [...files]) {
      if (file === from || file.startsWith(from + '/')) {
        const moved = to + file.slice(from.length);
        files.delete(file);
        files.set(moved, data);
        if (current === file) current = moved;
      }
    }
  }

  function setFontSize(px) {
    view.dispatch({ effects: fontSize.reconfigure(EditorView.theme({ '.cm-scroller': { fontSize: `${px}px` } })) });
  }

  // Neovim's ":w", ":q", ":wq" and ":x" work on the open file.
  if (vimKeys) {
    Vim.defineEx('write', 'w', () => save());
    Vim.defineEx('quit', 'q', () => current && onClose && onClose(current));
    Vim.defineEx('wq', 'wq', async () => { await save(); if (current) onClose && onClose(current); });
    Vim.defineEx('xit', 'x', async () => { await save(); if (current) onClose && onClose(current); });
  }

  function text(file = current) {
    const f = files.get(file);
    if (!f) return '';
    return file === current ? view.state.doc.toString() : f.state.doc.toString();
  }

  return { view, open, save, close, isModified, setFontSize, renamePath, text, focus: () => view.focus(), get current() { return current; } };
}

// ---------- Markdown preview ----------

// Turns Markdown into HTML for the preview. DOMPurify strips anything that could run code
// (scripts, onclick=..., javascript: links), so a Markdown file can never do anything but show itself.
// Pictures and links with a relative path are pointed at the file's own folder.
export function renderMarkdown(text, file) {
  const folder = 'file://' + file.slice(0, file.lastIndexOf('/') + 1);
  const html = marked.parse(text, { gfm: true, breaks: false });
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  const box = document.createElement('div');
  box.innerHTML = clean;
  for (const el of box.querySelectorAll('img[src], a[href]')) {
    const attr = el.tagName === 'IMG' ? 'src' : 'href';
    const value = el.getAttribute(attr);
    if (!value || /^([a-z]+:|#|\/)/i.test(value)) continue;
    el.setAttribute(attr, new URL(value, folder).href);
  }
  return box.innerHTML;
}

window.BajenEditor = { createEditor, renderMarkdown };
