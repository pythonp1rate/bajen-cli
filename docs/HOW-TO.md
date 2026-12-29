# BAJEN: how-to

BAJEN is your own terminal app: the big BAJEN logo, the animated claude snow day scene behind glass,
tabs, BAJEN IDE, which works like Cursor, and a Neovim mode. This file explains how to use it and change it.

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
│   ├── ide-logo.txt       ← MADS, shown in BAJEN IDE while no file is open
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
- **onto the editor in BAJEN IDE:** the picture opens in the picture viewer.

While you drag, a dashed line shows where it will land. Other kinds of files are left out, and BAJEN tells you so.

## BAJEN IDE and Neovim mode

There are two ways to write code. Everything around the code is the same, only the editor in the middle is different.
Where this guide says BAJEN IDE without mentioning Neovim mode, most things around the editor work in both:

- **BAJEN IDE** (**Ctrl+Shift+E**): type straight away, like in Cursor. The editor is Monaco, the one Cursor itself is built on.
- **Neovim mode** (**Ctrl+Shift+X**): your own Neovim.

The same key goes back to the terminal, and the other one switches. You can also click **BAJEN IDE** / **Neovim mode** at the bottom.
Your open files and the line you're on come along. The **</>** button next to **+** opens the one you used last.

**In BAJEN IDE:**

- It saves by itself a second after you stop typing (`"autoSave": false` in `config.json` turns that off). **Ctrl+S** saves right away.
  If something else has changed the same file, BAJEN asks which one to keep.
- **Ctrl+F** finds and **Ctrl+H** replaces in the file, **Ctrl+D** marks the next same word, **Alt+click** adds a cursor, **Ctrl+'** makes lines into comments,
  **Ctrl+W** closes the file, **Ctrl+B** hides the left panel. **F12** goes to a definition and **F2** renames it everywhere.
  The rest is in **Ctrl+Shift+P**.
- **Snippets:** type a short word and press **Tab** or **Enter** to get ready-made code. `rafce` becomes a whole React component, named after the file.
  **Tab** then takes you to the next place to fill in. They come from your Cursor and VS Code: extensions, and the ones you wrote yourself.
- **Tidy up the code:** **Shift+Alt+F** (or **Ctrl+Shift+I**). Prettier does it for JavaScript, TypeScript, CSS, HTML, JSON, Markdown and YAML, and Ruff for Python.
  It follows the project's own Prettier settings. To do it every time you press **Ctrl+S**, turn on **Tidy up when you press Ctrl+S** in the settings.
- JavaScript and TypeScript: errors, wrong types, suggestions from your other files (with the import added), **F12** and **F2**. It uses the project's own TypeScript if it has one.
  Plain JavaScript only gets type errors if the project asks for it (`checkJs`). In a new project, run `npm install` first, or its imports look wrong.
- Errors and suggestions for CSS and JSON are built in, and suggestions for HTML.
- Python uses Pyright and Ruff, Go gopls, and Bash and Lua their own: the same programs as your Neovim, installed there with `:Mason`.
  Python finds a `.venv` in the project by itself.
- A coloured edge next to the line numbers marks lines you've changed (solid: new, dashed: changed, arrow: something was removed).
  Faint text after the line you're on shows who last changed it.

**Two files side by side (BAJEN IDE):** press **Ctrl+Shift+D** in the editor, or right-click a file and pick **Open to the Side**.
Each side has its own tabs, and files open on the side you're in. The same file can be on both sides. The **×** at the top right goes back to one side.
In the terminal, Ctrl+Shift+D still splits the terminal.

**Run and debug Python (BAJEN IDE):**

1. Click left of a line number. A red dot shows that the program will stop there.
2. Press **F5**, or use the play icon at the far left. The program runs in a terminal tab of its own.
3. When it stops, the left panel shows what's in the variables. You can also point at a variable in the code.
4. **F5** goes on, **F10** goes to the next line, **F11** goes into a function, **Shift+F11** out of it and **Shift+F5** stops the program.

It also stops by itself when the program crashes. debugpy does the work: install it in Neovim mode with `:MasonInstall debugpy`.

**Python tests (BAJEN IDE):** click the flask at the far left and then **Run all tests**. A tick means passed and a ringed cross means failed, with the reason below.
Click a test to go to it. Point at one for buttons that run or debug just that test. The project needs pytest (`uv pip install pytest`).

**Changes side by side (BAJEN IDE):** click a changed file in the Git view. The old text is on the left and the new on the right.
The arrows jump between changes, and **One list** shows them in one column instead.

**What's in the window** (the parts about Neovim are for Neovim mode):

- **Explorer** on the left (like Cursor): the folder your terminal is in. Click a folder to open or close it,
  and click a file to open it. In a git project, files that git ignores are shown faded; elsewhere the hidden ones (starting with `.`) are.
  Changed files get the same letter as in Cursor: **M** changed, **U** new, **A** new and staged, **R** renamed, **!** conflict. A faint **●** on a folder means
  something inside it has changed. Only the dots have colours: blue changed, yellow-brown staged, green new or renamed, red conflict.
  The file tabs show the letters too.
  **↓** before a letter means the change is online and you haven't pulled it yet (as of your last fetch). The list updates itself within a few seconds when files come, go or change, wherever it happens.
  The project's name has its own row under EXPLORER: click it to fold the whole list away. Point at the list and four buttons show up:
  **New File**, **New Folder**, **Refresh Explorer** and **Collapse Folders** (closes every open folder).
- **Editor** in the middle, with a tab per open file. It's **your own Neovim** (`nvim`), with your config, plugins
  and hotkeys, so everything you do in Neovim works here too. Only the look is BAJEN's:
  - The file tabs follow Neovim: `:e`, `:bdelete`, Telescope and so on open and close tabs as well.
  - `:w` or **Ctrl+S** saves. `:bdelete`, or the **×** on the tab, closes one file.
  - Stay on a line for a moment and faint text after it shows **who last changed it, when, and the commit message**
    (in folders with git). `:Gitsigns toggle_current_line_blame` turns it off or on until you quit Neovim.
    `Space` `g` `g` opens Lazygit, a full git view (open a file from the project first).
  - `:q` in the last window quits Neovim and closes all its tabs. Click a file to start it again.
  - An unsaved file shows a **●** on its tab and **[+]** in the status line.
  - Tab size and other settings come from your Neovim config. The colours, the plain line numbers (1, 2, 3) and the
    hidden Neovim tabs and status line come from BAJEN (`app/src/nvim-look.lua`), and only apply inside BAJEN.
- **Status line** under the editor, quiet like Cursor's: the Neovim mode with a small dot (grey NORMAL,
  accent-coloured INSERT), the git branch, the file, then line and column, indent, and the language.
- **Every colour comes from the IDE view's theme**, Ayu Mirage (its accent, its 16 terminal colours and its `code` colours), so the code, explorer icons
  and Markdown preview all change with the theme.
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
- **>_** shows or hides the terminal panel, so the editor gets the whole height (same as **Ctrl+Shift+J**).

**BAJEN remembers where you were.** Close it in BAJEN IDE and it opens there again next time, in the same folder, with your
files, open folders and panel sizes as you left them. Close it in the normal view and it opens in the normal view.
Every folder has its own memory: go to another project in the terminal and leave BAJEN IDE and open it again, and its files come back.
Only saved text is remembered. If something isn't saved when you close, BAJEN asks: save, don't save, or cancel. What was in the terminal isn't kept.
It's stored in `~/.config/bajen/session.json`: delete that file to start fresh, or put `"rememberSession": false` in `config.json` to turn it off.

**The icons at the far left** (like Cursor) switch the left panel between **Files**, **Search**, **Git** and **Docker**.
The one you're in has a box around it. Click it again to hide the panel, and click any icon to bring it back.
Point at an icon to see its name.

**Errors and warnings** (like Cursor's Problems): the bottom line shows how many there are. Click it, or press **Ctrl+Shift+M**,
to see the list next to the terminal. Click a problem to go to that line, and a file's name to fold its problems away.
In Neovim mode they come from your own Neovim (its language servers and linters), so a language needs one of those there first (`:Mason`).
Only files you have open are checked. **TERMINAL** or **Ctrl+`** brings the terminal back.

**Finding things** (in the folder the explorer shows):

- **Ctrl+P** opens a file by name, like in Cursor. Type a part of the name, pick with ↑ ↓ and press **Enter**. Esc closes it.
  Before you type, your open files are at the top. In BAJEN IDE this wins over Neovim's and the shell's own Ctrl+P;
  outside BAJEN IDE the shell keeps it.
- **Search in all files:** click the magnifying glass at the far left, or press **Ctrl+Shift+F**. Click a result to go to that line,
  or press **Enter** for the first one. Esc empties the box. Capital letters only matter if you type one.
  It searches what's saved, so save first if you just wrote something.
- **Replace in all files:** write the new text in the box under the search and press **Enter**. BAJEN says how many places it is and asks
  first. Point at a file or a line to replace only there. **Undo** puts everything back, until the next replace or until you close BAJEN.
  Files with unsaved changes must be saved first.
- **Ctrl+Shift+P** lists everything BAJEN can do, with the shortcuts. Type a part of the name and press **Enter**. A `>` in Ctrl+P's box does the same.
- **The path above the code** (`app › src › git.js`) shows where the file is. Click a part to find it in the explorer.
- The searches skip what `.gitignore` leaves out, and `node_modules`, `.venv` and `__pycache__`. They need `ripgrep` (`rg`).

**The Git view** (like GitLens): click the branch icon at the far left, or press **Ctrl+Shift+G**.

- It shows the project of the file you have open. If you're not in a project, it lists the ones it finds: click one.
  Click the project's name at the top to switch to another.
- **Changes:** files changed since the last commit. The letters: **M** changed, **A** new, **D** deleted, **R** renamed,
  **U** new and not followed by git yet, **!** conflict.
- **Commits:** newest first. Click one to see who made it and its files; point at it for the full message and date.
  A **↑** means it isn't pushed yet.
- **Branches** (on this computer) and **Branches online** (as of your last fetch): click one to see its commits.
  ✓ marks the branch you're on. **Stashes** show up if you have any.
- Click a file to see what changed: new lines have a **+** and a solid edge, taken-away lines a **−** and a dashed edge.
- **Commit:** write a message at the top and press the button or **Ctrl+Enter**. It takes every change, unless you pick files first:
  point at a file and press **+** (**−** takes it out again). BAJEN asks if you have text that isn't saved.
- **Push**, **Pull** and **Publish this branch** show up under it when there's something to send or fetch. The refresh button
  also checks what's new online. If git says no, its answer shows in red and your message stays.
- It keeps itself up to date while it's showing. Switching branch and undoing changes you do in the terminal or in Lazygit.

**The Docker view:** click the container icon at the far left. The number on it is how many containers are running.

- It lists every container, grouped by project (docker compose). `1/4` means 1 of 4 is running. Click a project to fold it.
- **●** and **running** means it's on, **○** and **stopped** means it's off.
- The buttons on each row: **▶** start, **■** stop, **⟳** restart, and the page icon opens the **logs**.
  Logs open in a terminal tab of their own and keep following along. Close them with the **×** on the tab, or press Ctrl+C and then Enter.
- Point at a container for its full name, image, ports and how long it has been running or stopped.
- It keeps itself up to date while it's showing. It can't create or remove containers: do that in the terminal
  (`docker compose up -d` in the project's folder, for example).

**Dragging** (like Cursor): drag a file or folder onto another folder to move it there (BAJEN asks first; stay on a closed folder to open it).
Drag a file tab to change the order.

**More kinds of files and tools:**

- **Notebooks (.ipynb, BAJEN IDE):** click in a cell to write. **Ctrl+Enter** runs it, **Shift+Enter** runs it and goes to the next one.
  **Run all**, **Stop** and **Restart** are at the top. It saves by itself. Nothing runs until you ask. The project needs `ipykernel`
  (`uv pip install ipykernel`), else BAJEN uses the Python you have in the terminal. Interactive charts and widgets don't show.
- **Database:** the round stack of discs at the far left. BAJEN finds Postgres in the project's `.env` files, in running Docker containers and on this
  computer. Click a table to see its first 200 rows, or the pencil to write SQL (**Ctrl+Enter** runs it). Anything that may change the
  database asks you first. With an `.sql` file open: **Ctrl+Shift+P**, "Database: run this SQL". Passwords you type are forgotten when BAJEN closes.
- **Tailwind (BAJEN IDE):** class names are suggested as you type, with the colour next to them. Only in projects that use Tailwind.
- **Diagrams:** a ```` ```mermaid ```` block in a Markdown file is drawn in the preview (**Ctrl+Shift+V**).
- **CSV:** every column has its own colour in BAJEN IDE. **Ctrl+Shift+V** shows it as a table, and clicking a column's name sorts it.
- **PDF:** opens in a tab.
- **TODO list:** the list button at the top of the Search view shows every `TODO`, `FIXME`, `HACK`, `XXX` and `BUG` in comments, and empty `[ ]` boxes.
- **Pokémon:** they walk around at the bottom of the explorer, like in Cursor. **+** adds one (or picks a surprise), **−** removes one.
  Hold the mouse over one to make it happy. Drag the line above to change the height, or click **POKÉMON** to fold it away.
  Background (forest, castle, beach) and size are in the settings (**Ctrl+,**). The pictures come from the extension "VS Code Pokémon", so that has to be installed in Cursor or VS Code.
- **Live Server:** right-click an HTML file and choose **Open with Live Server**. The page reloads when you save. Only this computer can see it.
  Click **Live** at the bottom to stop it.

**Making, renaming and deleting files in the explorer** (like Cursor):

- The first two buttons next to the project's name make a **new file** or a **new folder**. Type the name in the
  box that appears and press **Enter** (Esc cancels). It goes inside the folder you last clicked, or next to the
  file you last clicked. A new file opens in the editor straight away.
- **Right-click** anything in the explorer for **New File**, **New Folder**, **Rename**, **Copy Path** and **Delete**.
  Right-click empty space to make something at the top level.
- **Rename:** right-click → Rename, or click it and press **F2**. Type the new name and press Enter.
  A file that's open in the editor keeps its tab, its changes and its undo history under the new name.
- **Delete:** right-click → Delete. BAJEN asks first, then moves it to the **trash**, so you can get it back from there
  with your file manager. Its tab closes too. If it can't be moved to the trash, nothing is deleted.
- BAJEN never overwrites: if the name is already taken, it tells you and changes nothing.

| Keys | What it does |
|---|---|
| Ctrl+Shift+E | BAJEN IDE, on / off |
| Ctrl+Shift+X | Neovim mode, on / off |
| Ctrl+Shift+P | Everything BAJEN can do (in BAJEN IDE and Neovim mode) |
| Ctrl+, | Settings |
| F5 / F9 | Run and debug the Python file / stop at this line (BAJEN IDE) |
| Ctrl+` | Jump between the editor and the terminal |
| Ctrl+P | Open a file by name |
| Ctrl+Shift+F | Search in all files |
| Ctrl+Shift+G | Switch the left panel between Files and Git |
| Ctrl+Shift+B | Show / hide the left panel |
| Ctrl+Shift+M | Show / hide the list of errors and warnings |
| Ctrl+Shift+J | Show / hide the terminal panel (Ctrl+J works too, except inside Neovim, which gets that key itself) |
| Ctrl+Shift+V | In a Markdown or CSV file: switch between text and preview |
| Drag the thin line next to the explorer, or above the terminal | Make that part bigger or smaller |

The only editor settings in `config.json` are for the text (see "Change things"): apart from its look, the editor follows your Neovim config (`~/.config/nvim`).

## How it's put together

```
bajen-cli/app/
├── config.json          ← your settings: theme, logo and its colours, shell, font, text size, animation on/off
├── themes/
│   ├── ayu-mirage.json       ← the IDE view: the same colours as Ayu Mirage in Cursor, with the snow scene behind
│   └── clawd-snow-day.json   ← colours, glass, which animated scene to play
├── src/
│   ├── main.js          ← opens the window and runs fish behind the scenes
│   ├── preload.js       ← the safe bridge between the window and main.js
│   ├── index.html       ← the page inside the window
│   ├── style.css        ← the glass look
│   ├── renderer.js      ← draws the logo, the tabs, the terminals and BAJEN IDE
│   ├── nvim-bridge.lua  ← runs inside Neovim and tells BAJEN about open files, mode and cursor
│   ├── nvim-look.lua    ← gives that Neovim BAJEN's colours
│   ├── codeeditor.js    ← the editor in BAJEN IDE (Monaco)
│   ├── splitview.js     ← the right side when two files are side by side
│   ├── debugview.js     ← runs and debugs Python
│   ├── tests.js         ← finds and runs Python tests
│   ├── testview.js      ← draws the test panel
│   ├── python/          ← small helpers for pytest and notebooks
│   ├── themes.js        ← reads themes and file icons, and gets more from open-vsx.org
│   ├── icons.js         ← draws the file icons
│   ├── prettier.js      ← tidies up code with Prettier
│   ├── settings.js      ← the settings page
│   ├── codelang.js      ← its errors and suggestions for Python, Go, Bash and Lua
│   ├── lsp.js           ← starts the programs that find them
│   ├── git.js           ← reads git projects, and commits, pushes and pulls when you ask
│   ├── gitview.js       ← draws the Git view and a file's changes
│   ├── search.js        ← finds files and text with ripgrep, and replaces text
│   ├── problems.js      ← draws the list of errors and warnings
│   ├── finder.js        ← draws Ctrl+P and the Search view
│   ├── docker.js        ← lists, starts, stops and restarts Docker containers
│   ├── dockerview.js    ← draws the Docker view
│   ├── markdown.js      ← turns Markdown into the preview, with diagrams
│   ├── pages.js         ← tabs that aren't text: PDF, notebooks and databases
│   ├── notebook.js      ← starts the Python behind a notebook
│   ├── notebookview.js  ← draws notebooks
│   ├── database.js      ← talks to Postgres
│   ├── databaseview.js  ← draws the Database view and runs your SQL
│   ├── tableview.js     ← draws tables and reads CSV
│   ├── pokemon.js       ← the Pokémon at the bottom of the explorer
│   ├── live.js          ← the small web server for HTML files
│   ├── scene.js         ← the animated Snow Day scene (drawn on the graphics card)
│   └── snow.js          ← simple falling snow, used only if the scene can't run
├── package.json         ← the list of pieces the app is built from
└── node_modules/        ← those pieces, downloaded (not saved in git)
```

Only one chain, no nesting: **BAJEN window → fish**. Kitty isn't involved.
Inside BAJEN, fish skips the fastfetch picture, because that's only set up for kitty.

## Change things

Most settings are on the settings page: press **Ctrl+,** or click the gear at the bottom left in BAJEN IDE. It writes them to `config.json`.
The rest you change in the file itself.

- **Text size or font:** edit `fontSize` or `fontFamily` in `config.json`, then reopen BAJEN.
- **Text size or font of the code in BAJEN IDE:** `editorFontSize`, `editorFontFamily` and `editorLineHeight`.
  Take them away to use the same text as the terminal.
- **Which mode the </> button opens the first time:** `"editorMode"`: `"cursor"` (BAJEN IDE) or `"neovim"`. After that BAJEN remembers the last one.
- **Checking GitHub by itself:** every 3 minutes BAJEN looks for new commits and shows ↓ and ↑ at the bottom. Your files don't change until you pull.
  `"autoFetch": false` turns it off.
- **Logo:** switch `logos/logo.txt` as described above. BAJEN picks it up the next time it opens.
- **Logo in BAJEN IDE:** `ideLogo` in `config.json` points to it (`logos/ide-logo.txt`).
- **Words under the logo:** edit `subtitle` in `config.json`.
- **Logo colours:** under `logoColors` in `config.json`, `style` picks the look:
  - `"plain"` (in use now): exactly like `logos/logo.txt`, in the normal text colour.
  - `"gradient"`: a smooth fade from left to right through the `gradient` colours (orange → pink → blue).
  - `"stripes"`: the blocks take turns through the `stripes` colours (white and leaf green). `direction` sets
    which way the stripes run (`"rows"`, `"columns"` or `"diagonal"`), `stripeWidth` how thick they are, and
    `shadow` the colour of the thin lines.
  - `shadow`: the colour of the thin lines around the letters, now deep forest green `#24502c`.
- **Switch theme in BAJEN IDE:** press **Ctrl+K** and then **Ctrl+T** in the code, or choose **Themes: choose colours** in **Ctrl+Shift+P**.
  The arrow keys show each theme right away, **Enter** keeps it and **Esc** goes back. The list has BAJEN's own themes and the ones
  you have in Cursor and VS Code.
- **Get more themes:** choose **Get more themes online…** at the top of that list and search. They come from open-vsx.org, a free and open shop.
  What you type there is sent to that site. Only colours, pictures and fonts are kept, never code. They're saved in `~/.config/bajen/themes`.
- **File icons:** **Themes: choose file icons** in **Ctrl+Shift+P**. If icons came from Cursor and you remove them there, BAJEN uses its own.
- **Theme in the terminal view:** `"theme"` in `config.json` (now `"clawd-snow-day"`), or the settings page. Reopen BAJEN to see it.
  Without `"ideTheme"`, both views use `"theme"`.
- **Turn the animation off:** set `"animatedBackground": false` in `config.json`. You then get plain falling snow.
  To turn that off too, set `"enabled": false` under `"snow"` in your theme's file in `themes/`.
- **See the scene more or less clearly:** in your theme's file in `themes/`, change the last number of `"glass"`
  (`0.8` in Ayu Mirage, `0.6` in Snow Day). Lower shows more of the scene, higher makes the text easier to read.
- **A new theme:** copy `themes/ayu-mirage.json` to a new name, change the colours,
  then put that name (without `.json`) in `"theme"` or `"ideTheme"` in `config.json`. The `code` part (colours for keywords, text, numbers and so on) and `logoColor`
  can be left out: BAJEN then uses the terminal colours.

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

- Dragging the line between split panes to resize them, dragging tabs to reorder them, more themes, and anything else you come up with.
- Afterwards: clean up the old kitty and fish files (duplicates, broken commands, unused add-ons).
