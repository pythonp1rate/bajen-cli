# BAJEN

My own terminal app: a big block-letter logo, an animated snow-day scene behind the glass, tabs,
and BAJEN IDE, which mixes Cursor (file explorer, editor tabs, Markdown preview, terminal panel)
and a choice of two editors: Monaco, which works like Cursor, or your own Neovim, config and plugins included.

![BAJEN IDE](docs/screenshots/ide.png)

| Terminal | Tabs | Markdown preview |
|---|---|---|
| ![](docs/screenshots/terminal.png) | ![](docs/screenshots/tabs.png) | ![](docs/screenshots/markdown.png) |

Built with Electron, xterm.js, node-pty, Monaco and Neovim (`nvim` must be installed for Neovim mode, and `ripgrep` for its search). Linux only for now.

## Run it

```bash
cd app
npm install
node node_modules/electron/install.js
npx electron-rebuild -f -w node-pty
npm start
```

Then, from the `bajen-cli` folder, link the launcher so `bajen` works from any terminal:

```bash
ln -s "$PWD/bin/bajen" ~/.local/bin/bajen
```

All the details (keys, settings, logos, themes) are in [docs/HOW-TO.md](docs/HOW-TO.md).

## What's where

| Folder | What's in it |
|---|---|
| `bin/` | the `bajen` command |
| `app/` | the app: `config.json` (settings), `themes/`, and the code in `src/` |
| `logos/` | the logo in use (`logo.txt`), the original (`og-logo.txt`), drafts and the fatten tool |
| `docs/` | the how-to and screenshots |
| `licenses/` | licences of things BAJEN borrows |

## Credits

The snow-day scene is translated from the Clawd Snow Day theme by ClaudeFolio, under the MIT licence
(full text in [licenses/clawd-snow-day-MIT.txt](licenses/clawd-snow-day-MIT.txt)).
The Ayu Mirage colours come from the Ayu theme by Ike Kurghinyan, also under the MIT licence
(full text in [licenses/ayu-MIT.txt](licenses/ayu-MIT.txt)).
The Docker view's icon comes from Microsoft's Container Tools extension, also under the MIT licence
(full text in [licenses/container-tools-MIT.txt](licenses/container-tools-MIT.txt)).
The editor in BAJEN IDE is Microsoft's Monaco Editor, also under the MIT licence. Its help with JavaScript and TypeScript
comes from TypeScript and typescript-language-server, both under the Apache 2.0 licence. Prettier (MIT licence) tidies up code,
the Tailwind CSS language server (MIT licence) helps with class names, and Mermaid (MIT licence) draws diagrams.
Clawd is Anthropic's mascot; this is an unofficial fan project, not made by or affiliated with Anthropic.
