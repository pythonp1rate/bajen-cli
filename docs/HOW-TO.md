# BAJEN: how-to

BAJEN is your own terminal app: the big BAJEN logo, the animated claude snow day scene behind glass,
tabs, and an IDE mode that mixes Cursor and Neovim. This file explains how to use it and change it.

## What's in here

```
bajen-cli/
├── README.md              ← the short intro (what GitHub shows first)
├── bin/
│   └── bajen              ← the "bajen" command; Super+B runs it too
├── app/                   ← the app itself (settings, theme and code, see "How it's put together")
├── logos/
│   ├── logo.txt           ← the logo in use: a shortcut that points to one of the files below
│   ├── current-logo.txt   ← BAJEN in the fat style, in use right now
│   ├── og-logo.txt        ← the original BAJEN logo
│   ├── drafts/            ← other names and styles to try (mads, smoothwiz, pythonp1rate, extra fat)
│   └── tools/fatten.py    ← makes a fatter version of any logo
└── docs/
    ├── HOW-TO.md          ← this file
    └── screenshots/       ← pictures of BAJEN for the README
```bash
ls -l ~/bajen-cli/logos/logo.txt
```

The end of the line shows it, for example `logo.txt -> current-logo.txt`.

## Look at the logos

All of them:

```bash
command cat ~/bajen-cli/logos/*.txt ~/bajen-cli/logos/drafts/*.txt
```

Only the one in use:

```bash
command cat ~/bajen-cli/logos/logo.txt
```

(`command cat` uses the plain `cat`. Your shell normally swaps `cat` for `bat`, which adds line numbers and borders.)

## Switch to another logo

Point the shortcut at a different file. For example, to use SMOOTHWIZ:

```bash
ln -sfn drafts/smoothwiz.txt ~/bajen-cli/logos/logo.txt
```

To go back to BAJEN:

```bash
ln -sfn current-logo.txt ~/bajen-cli/logos/logo.txt
```

Write the path from the `logos` folder (`drafts/smoothwiz.txt`), not the full path. The shortcut then keeps working even if the folder moves.

## Make a logo for a new name

Swap `NEWNAME` for the word you want. The letters always come out in capitals.

```bash
uvx --from pyfiglet pyfiglet -f ansi_shadow -w 200 NEWNAME > ~/bajen-cli/logos/newname.txt
```

Then look at it:

```bash
command cat ~/bajen-cli/logos/newname.txt
```

Tips:
- `ansi_shadow` is the style you picked. Each letter is about 8 characters wide, so a 5-letter name is about 40 characters and a 12-letter name is about 100.
  Long names only fit in a wide window. In a narrow one the letters wrap onto the next line and break.
- To try the flatter style without the shadow, use `ansi_regular` in place of `ansi_shadow`.
- The first run downloads the logo tool, so it takes a few seconds. Later runs are quick.

## Delete a logo you don't want

```bash
rm ~/bajen-cli/logos/drafts/pythonp1rate.txt
```

Don't delete the file `logo.txt` points to, or the shortcut will point at nothing. Switch first, then delete.

## Saving it in git and putting it on GitHub

Everything for BAJEN is in one folder: **`~/bajen-cli`** (in your home folder). That folder is the repo.
It's outside `~/dotfiles`, so it gets its own repository. `.gitignore` already leaves out the big downloaded
folder (`app/node_modules`, about 400 MB), so the repo itself is only about 2 MB.

**1. Start the repo and save the first snapshot** (once):

```bash
git init -b main ~/bajen-cli
```

```bash
git -C ~/bajen-cli add .
```

```bash
git -C ~/bajen-cli commit -m "BAJEN: first version"
```

**2. Put it on GitHub.** With the GitHub command-line tool (`gh`), this makes the repo on GitHub and pushes in one go.
Change `--private` to `--public` if you want everyone to see it:

```bash
cd ~/bajen-cli && gh repo create bajen --private --source=. --remote=origin --push
```

Without `gh`: make an empty repo called `bajen` on github.com (no README), then:

```bash
git -C ~/bajen-cli remote add origin git@github.com:pythonP1rate/bajen.git
```

```bash
git -C ~/bajen-cli push -u origin main
```

**3. After that**, whenever you're happy with a change:

```bash
git -C ~/bajen-cli add .
```

```bash
git -C ~/bajen-cli commit -m "BAJEN: describe what changed"
```

```bash
git -C ~/bajen-cli push
```

# The BAJEN app

Your own terminal window. It shows the logo from `logos/logo.txt` in plain white blocks with a thin outline, and behind
a dark glass panel it plays the animated Clawd Snow Day scene: one Clawd sledding down the hill, one waving by
the snowman, one skating on the pond, a cabin with flickering windows, roof lights and chimney smoke, a moon,
twinkling stars and falling snow. Moving the mouse stirs up snow and warms the windows. Click and the
Clawd by the snowman throws a snowball while all three jump.

Inside, it runs fish, so everything works there: commands, scripts, ssh and full Neovim.

The scene is translated from the Clawd Snow Day theme by ClaudeFolio (MIT licence). Clawd is Anthropic's
mascot; it's an unofficial fan theme. It runs at most 30 frames a second and pauses when the window is hidden.

## Open it

- Press **Super+B**, or
- type `bajen` in any terminal. BAJEN opens in its own window and your terminal is free again straight away.
  You can close that terminal; BAJEN keeps running.

Close BAJEN by typing `exit` or closing the window.

To open it already split in two (see "Split view" below):

```bash
bajen --split
```

```bash
bajen --split down
```

The first opens two terminals side by side, the second one above the other. `bajen --help` lists these.

(The `bajen` command is the file `~/bajen-cli/bin/bajen`; `~/.local/bin/bajen` points to it, and Super+B runs it.
Your Bluetooth panel moved from Super+B to **Super+Shift+B**.)

## Tabs, keys and the status bar

BAJEN is laid out like the Claude app and Cursor: tabs along the top, your terminal in the middle,
and a status bar along the bottom. Every tab runs its own fish. A new tab opens in the same folder
as the tab you're in. Each tab is named after its folder, or after the program running in it (for example `nvim · dotfiles`).

The status bar shows, from left to right: the git branch (if the folder is in a git repository), the folder,
the program running, which tab you're on, and the theme.

| Keys | What it does |
|---|---|
| Ctrl+Shift+T, the **+** button, or double-click empty tab-bar space | New tab |
| Ctrl+Shift+W | Close the pane you're in (or the tab, if it isn't split). Closing the last one closes the window |
| the **×** on a tab, or middle-click a tab | Close the whole tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+Page Down / Ctrl+Page Up | Next / previous tab |
| Ctrl+1 … Ctrl+9 | Go to tab 1 … 9 |
| Select text with the mouse | Copies it |
| Ctrl+click a link | Opens it in your web browser (Firefox) |
| Ctrl+Shift+C | Copy |
| Ctrl+Shift+V | Paste |
| Ctrl+Shift+N | New BAJEN window |
| Ctrl + `=` / Ctrl + `-` | Bigger / smaller text (all tabs) |
| Ctrl+0 | Text size back to normal |

Typing `exit` in a tab closes that tab (in a split tab: just that pane).

## Split view

A tab can show several terminals at once, each with its own fish, opened in the same folder as the one you split.
The one you're typing in is bright; the others are dimmed a little. The status bar then says, for example, `pane 2 of 3`.

| Keys | What it does |
|---|---|
| Ctrl+Shift+D, or the split button next to **+** | Split side by side |
| Ctrl+Shift+S, or Shift+click the split button | Split one above the other |
| Ctrl+Shift+← → ↑ ↓, or click a pane | Move to the pane on that side |
| Ctrl+Shift+W, or type `exit` | Close the pane you're in |

You can split again inside a split, for example side by side and then the right half top and bottom.
If a pane is too small to split, BAJEN says so.

To have every new BAJEN window start split, set `"split"` in `config.json` to `"right"` (side by side)
or `"down"` (one above the other). `"off"` is no split. `bajen --split …` wins over this setting for that window,
and `bajen --split off` opens one without a split.

## Drag and drop pictures

Drag a PNG or JPEG picture from your file manager into BAJEN:

- **onto a terminal:** its full path is typed in there, ready to use in a command (spaces get a `\` in front so it still works).
  Drop several and you get all their paths.
- **onto the editor in IDE mode:** the picture opens in the picture viewer.

While you drag, a dashed line shows where it will land. Other kinds of files are left out, and BAJEN tells you so.

## IDE mode (a mix of Cursor and Neovim)

Press **Ctrl+Shift+E**, or the **</>** button next to **+** in the tab bar. BAJEN switches to an IDE layout,
and the same key switches back:

- **Explorer** on the left (like Cursor): the folder your terminal is in. Click a folder to open or close it,
  and click a file to open it. The ⟳ button refreshes the list. Hidden files (starting with `.`) are shown faded.
- **Editor** in the middle, with a tab per open file and coloured code. It uses **Neovim's keys**:
  - It starts in **NORMAL** mode (moving around): `h j k l`, `w`, `b`, `gg`, `G`, `/` to search, and so on.
  - `i` (or `a`, `o`) goes to **INSERT** mode to type. **Esc** goes back to NORMAL.
  - `v` selects (**VISUAL**), then `y` copies, `d` deletes and `p` pastes.
  - `:w` saves, `:q` closes the file, `:wq` saves and closes. **Ctrl+S** also saves.
  - The line numbers count from the cursor line, like Neovim's `relativenumber`.
  - An unsaved file shows a **●** on its tab and **[+]** in the status line.
- **Status line** under the editor, quiet like Cursor's: the Neovim mode with a small dot (grey NORMAL,
  accent-coloured INSERT), the git branch, the file, then line and column, indent, and the language.
- **Every colour comes from the BAJEN theme** (its accent and its 16 terminal colours), so the editor,
  explorer icons and Markdown preview change with the theme. Nothing is fixed to one theme.
- **Pictures** (png, jpg, gif, webp, svg, …) open in a picture viewer instead of the editor. The status line shows
  their size in pixels. Click the picture to flip between "fit to the window" and real size.
- **Terminal panel** underneath (like Cursor): your terminal tab, still fully working.

**Buttons on the right of the file tabs** (like Cursor):

- In a **Markdown file** (`.md`), a switch with three choices appears:
  - **Code**: the Markdown text, for editing.
  - **Split**: text on the left, preview on the right. The preview updates as you type. Drag the line between them to resize.
  - **Preview**: only the finished page, with headings, lists, tables, code blocks and pictures.
  **Ctrl+Shift+V** (while the editor is focused) flips between Code and Preview, and double-clicking the
  preview jumps back to Code. In the preview, web links open in your browser, links to other files open them
  in BAJEN, and `#heading` links scroll to that heading. Anything in a Markdown file that could run code is stripped out.
- **☰** shows or hides the explorer (same as Ctrl+Shift+B).
- **>_** shows or hides the terminal panel, so the editor gets the whole height (same as **Ctrl+J**).

**Making and renaming files in the explorer** (like Cursor):

- The two small buttons at the top of the explorer make a **new file** or a **new folder**. Type the name in the
  box that appears and press **Enter** (Esc cancels). It goes inside the folder you last clicked, or next to the
  file you last clicked. A new file opens in the editor straight away.
- **Right-click** anything in the explorer for **New File**, **New Folder**, **Rename** and **Copy Path**.
  Right-click empty space to make something at the top level.
- **Rename:** right-click → Rename, or click it and press **F2**. Type the new name and press Enter.
  A file that's open in the editor keeps its tab, its changes and its undo history under the new name.
- BAJEN never overwrites: if the name is already taken, it tells you and changes nothing.

| Keys | What it does |
|---|---|
| Ctrl+Shift+E | IDE mode on / off |
| Ctrl+` | Jump between the editor and the terminal |
| Ctrl+Shift+B | Show / hide the explorer |
| Ctrl+J | Show / hide the terminal panel |
| Ctrl+Shift+V | In a Markdown file: switch between text and preview |
| Drag the thin line next to the explorer, or above the terminal | Make that part bigger or smaller |

Editor settings live under `"editor"` in `config.json`. `vimKeys` turns the Neovim keys on or off
(off means normal typing, like Cursor), `relativeLineNumbers` set to `true` counts line numbers from the cursor like Neovim (off by default),
and `tabSize` sets how many spaces a Tab is.

## How it's put together

```
bajen-cli/app/
├── config.json          ← your settings: theme, logo and its colours, shell, font, text size, animation on/off
├── themes/
│   └── clawd-snow-day.json   ← colours, glass, which animated scene to play
├── src/
│   ├── main.js          ← opens the window and runs fish behind the scenes
│   ├── preload.js       ← the safe bridge between the window and main.js
│   ├── index.html       ← the page inside the window
│   ├── style.css        ← the glass look
│   ├── renderer.js      ← draws the logo, the tabs, the terminals and the IDE mode
│   ├── editor/editor-entry.js ← the code editor (Neovim keys, colours, line numbers)
│   ├── editor.bundle.js ← the editor packed into one file (made from editor-entry.js)
│   ├── scene.js         ← the animated Snow Day scene (drawn on the graphics card)
│   └── snow.js          ← simple falling snow, used only if the scene can't run
├── package.json         ← the list of pieces the app is built from
└── node_modules/        ← those pieces, downloaded (not saved in git)
```

Only one chain, no nesting: **BAJEN window → fish**. Kitty isn't involved.
Inside BAJEN, fish skips the fastfetch picture, because that's only set up for kitty.

## Change things

- **Text size or font:** edit `fontSize` or `fontFamily` in `config.json`, then reopen BAJEN.
- **Logo:** switch `logos/logo.txt` as described above. BAJEN picks it up the next time it opens.
- **Words under the logo:** edit `subtitle` in `config.json`.
- **Logo colours:** under `logoColors` in `config.json`, `style` picks the look:
  - `"plain"` (in use now): exactly like `logos/logo.txt`, in the normal text colour.
  - `"gradient"`: a smooth fade from left to right through the `gradient` colours (orange → pink → blue).
  - `"stripes"`: the blocks take turns through the `stripes` colours (white and leaf green). `direction` sets
    which way the stripes run (`"rows"`, `"columns"` or `"diagonal"`), `stripeWidth` how thick they are, and
    `shadow` the colour of the thin lines.
  - `shadow`: the colour of the thin lines around the letters, now deep forest green `#24502c`.
- **Turn the animation off:** set `"animatedBackground": false` in `config.json`. You then get plain falling snow.
  To turn that off too, set `"enabled": false` under `"snow"` in `themes/clawd-snow-day.json`.
- **See the scene more or less clearly:** in `themes/clawd-snow-day.json`, change the last number of `"glass"`
  (now `0.6`). Lower shows more of the scene, higher makes the text easier to read.
- **A new theme:** copy `themes/clawd-snow-day.json` to a new name, change the colours,
  then put that name (without `.json`) in `"theme"` in `config.json`.

## After changing the editor code

If you change `src/editor/editor-entry.js`, pack it again before reopening BAJEN:

```bash
cd ~/bajen-cli/app && npm run build-editor
```

## If it won't start after a fresh install

Download the pieces again, then the Electron engine, then rebuild the part that talks to fish:

```bash
cd ~/bajen-cli/app && npm install
```

```bash
cd ~/bajen-cli/app && node node_modules/electron/install.js
```

(BAJEN uses Electron 37, because that version was already saved on your computer.)

```bash
cd ~/bajen-cli/app && npm run rebuild
```

## What comes next

- Quick-open a file by name (like Cursor's Ctrl+P), search across files, new / rename / delete files from the explorer.
- Dragging the line between split panes to resize them, dragging tabs to reorder them, more themes, and anything else you come up with.
- Afterwards: clean up the old kitty and fish files (duplicates, broken commands, unused add-ons).
