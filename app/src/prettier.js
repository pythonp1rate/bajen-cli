// BAJEN: tidies up code with Prettier. Runs as a program of its own (main.js starts it), so a huge file can't freeze
// the window. The project's own Prettier is used if it has one, with the project's settings; else the one in BAJEN.

const path = require('path');
const { createRequire } = require('module');
const { pathToFileURL } = require('url');
const fs = require('fs');

const loaded = new Map();
async function prettierFor(file) {
  let found;
  try { found = createRequire(file).resolve('prettier'); } catch { found = require.resolve('prettier'); }
  if (!loaded.has(found)) loaded.set(found, import(pathToFileURL(found).href).then((m) => (m.format ? m : m.default)));
  return loaded.get(found);
}
function ignoreFile(file) {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const f = path.join(dir, '.prettierignore');
    if (fs.existsSync(f)) return f;
    if (dir === path.dirname(dir) || fs.existsSync(path.join(dir, '.git'))) return undefined;
  }
}

async function format({ file, text, tabWidth, useTabs }) {
  const prettier = await prettierFor(file);
  if (prettier.clearConfigCache) await prettier.clearConfigCache(); // you may have just changed the settings
  const own = await prettier.resolveConfig(file, { editorconfig: true });
  const options = own || { tabWidth, useTabs }; // no settings in the project: keep the file's own indentation
  const info = await prettier.getFileInfo(file, { ignorePath: ignoreFile(file), plugins: options.plugins || [] });
  if (info.ignored) return { skipped: 'The project tells Prettier to leave this file alone' };
  const parser = options.parser || info.inferredParser;
  if (!parser) return { skipped: "Prettier doesn't know this kind of file" };
  return { text: await prettier.format(text, { ...options, parser, filepath: file }) };
}

process.on('message', async ({ id, ...what }) => {
  let answer;
  try { answer = await format(what); } catch (err) { answer = { error: String(err && err.message || err).split('\n')[0].slice(0, 300) }; }
  process.send({ id, answer });
});
process.on('disconnect', () => process.exit(0));
