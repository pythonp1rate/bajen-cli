-- Makes the Neovim inside BAJEN look like the rest of BAJEN: see-through, with every colour taken from the
-- BAJEN theme (its accent and its 16 terminal colours). nvim-bridge.lua runs this after your own config has
-- loaded. It only changes this running Neovim: your config files, and Neovim anywhere else, stay the same.

return function(theme)
  local p = theme.terminal
  local fg, sky, accent = p.foreground, theme.window.skyTop, theme.accent or p.cursor

  -- Neovim can't draw half see-through colours, so mix them with the theme's sky colour instead.
  local function mix(colour, amount)
    local out = '#'
    for i = 2, 6, 2 do
      local a, b = tonumber(colour:sub(i, i + 1), 16), tonumber(sky:sub(i, i + 1), 16)
      out = out .. ('%02x'):format(math.floor(b + (a - b) * amount + 0.5))
    end
    return out
  end

  local text = { fg = fg }
  local soft = { fg = mix(fg, 0.85) }     -- property names
  local quiet = { fg = mix(fg, 0.6) }     -- brackets, commas, operators
  local faint = { fg = mix(fg, 0.3) }     -- line numbers
  local comment = { fg = mix(fg, 0.42), italic = true }
  local keyword, string, number = { fg = p.magenta }, { fg = p.green }, { fg = p.yellow }
  local func, kind, tag = { fg = p.blue }, { fg = p.cyan }, { fg = p.red }
  local link = { fg = p.blue, underline = true }
  local heading = { fg = fg, bold = true }
  local picked = { bg = mix(accent, 0.25) }
  local popup = { fg = fg, bg = sky }
  local border = { fg = mix(fg, 0.25), bg = sky }

  local groups = {
    -- The window
    Normal = text, NormalNC = text, SignColumn = {}, FoldColumn = faint, EndOfBuffer = { fg = mix(fg, 0.12) },
    LineNr = faint, CursorLineNr = soft, CursorLineSign = {}, CursorLineFold = faint,
    -- renderer.js draws exactly this colour see-through (see ACTIVE_LINE there).
    CursorLine = { bg = mix(fg, 0.035) }, CursorColumn = { link = 'CursorLine' }, ColorColumn = { link = 'CursorLine' },
    WinSeparator = { fg = mix(fg, 0.12) }, Visual = { bg = p.selectionBackground }, Folded = comment,
    StatusLine = quiet, StatusLineNC = faint, WinBar = quiet, WinBarNC = faint,
    TabLine = quiet, TabLineFill = {}, TabLineSel = heading,
    MatchParen = { bg = mix(fg, 0.2) }, NonText = { fg = mix(fg, 0.2) }, Whitespace = { fg = mix(fg, 0.12) },
    SpecialKey = quiet, Conceal = quiet, Directory = func, Title = heading,
    Search = picked, IncSearch = { bg = mix(accent, 0.5) }, CurSearch = { link = 'IncSearch' }, Substitute = { link = 'IncSearch' },
    ErrorMsg = tag, WarningMsg = number, MoreMsg = func, ModeMsg = soft, Question = func, QuickFixLine = picked,

    -- Popups
    NormalFloat = popup, FloatBorder = border, FloatTitle = { fg = accent, bg = sky, bold = true }, FloatFooter = border,
    Pmenu = popup, PmenuSel = picked, PmenuKind = { fg = p.cyan, bg = sky }, PmenuExtra = { fg = mix(fg, 0.42), bg = sky },
    PmenuSbar = { bg = mix(fg, 0.05) }, PmenuThumb = { bg = mix(fg, 0.2) }, PmenuMatch = { fg = accent }, PmenuMatchSel = { fg = accent },

    -- Code
    Comment = comment, String = string, Character = string, Number = number, Boolean = number, Float = number, Constant = text,
    Identifier = text, Function = func, Statement = keyword, Keyword = keyword, Operator = quiet, Delimiter = quiet,
    PreProc = keyword, Include = keyword, Type = kind, StorageClass = keyword, Structure = keyword, Special = quiet,
    SpecialChar = text, Tag = tag, Underlined = link, Error = tag, Todo = { fg = accent, bold = true },
    ['@variable'] = text, ['@variable.builtin'] = text, ['@variable.parameter'] = text, ['@variable.member'] = soft,
    ['@property'] = soft, ['@attribute'] = soft, ['@constant'] = text, ['@constant.builtin'] = number, ['@module'] = text,
    ['@string.escape'] = text, ['@string.regexp'] = string, ['@string.special'] = string, ['@string.special.url'] = link,
    ['@function.builtin'] = func, ['@function.macro'] = func, ['@constructor'] = kind, ['@type.builtin'] = kind,
    ['@keyword.operator'] = keyword, ['@operator'] = quiet, ['@punctuation'] = quiet, ['@punctuation.special'] = quiet,
    ['@tag'] = tag, ['@tag.builtin'] = tag, ['@tag.attribute'] = soft, ['@tag.delimiter'] = quiet, ['@constructor.lua'] = quiet,
    ['@markup.heading'] = heading, ['@markup.strong'] = { bold = true }, ['@markup.italic'] = { italic = true },
    ['@markup.link'] = link, ['@markup.link.label'] = func, ['@markup.link.url'] = link, ['@markup.raw'] = string,
    ['@markup.list'] = quiet, ['@markup.quote'] = comment,
    ['@lsp.type.variable'] = {}, -- the language server only says "a variable": keep the finer colours above

    -- Errors, warnings and git changes
    DiagnosticError = tag, DiagnosticWarn = number, DiagnosticInfo = func, DiagnosticHint = kind, DiagnosticOk = string,
    DiagnosticUnderlineError = { undercurl = true, sp = p.red }, DiagnosticUnderlineWarn = { undercurl = true, sp = p.yellow },
    DiagnosticUnderlineInfo = { undercurl = true, sp = p.blue }, DiagnosticUnderlineHint = { undercurl = true, sp = p.cyan },
    DiagnosticUnnecessary = {},
    Added = string, Changed = func, Removed = tag,
    DiffAdd = { bg = mix(p.green, 0.18) }, DiffChange = { bg = mix(p.blue, 0.15) }, DiffDelete = { bg = mix(p.red, 0.18) },
    DiffText = { bg = mix(p.blue, 0.35) },

    -- The thin lines that show indentation
    SnacksIndent = { fg = mix(fg, 0.08) }, SnacksIndentScope = { fg = mix(fg, 0.22) },
    LspReferenceText = { bg = mix(fg, 0.1) }, LspReferenceRead = { bg = mix(fg, 0.1) }, LspReferenceWrite = { bg = mix(fg, 0.1) },
  }

  local look = {}

  function look.colours()
    if vim.o.background ~= 'dark' then vim.o.background = 'dark' end
    vim.cmd('highlight clear')
    vim.g.colors_name = 'bajen'
    for name, style in pairs(groups) do vim.api.nvim_set_hl(0, name, style) end
    local ansi = { 'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white' }
    for i, name in ipairs(ansi) do
      vim.g['terminal_color_' .. (i - 1)] = p[name]
      vim.g['terminal_color_' .. (i + 7)] = p['bright' .. name:sub(1, 1):upper() .. name:sub(2)]
    end
    -- Let plugins pick up the new colours.
    vim.api.nvim_exec_autocmds('ColorScheme', { pattern = 'bajen', modeline = false })
  end

  -- Ordinary line numbers (1, 2, 3), like BAJEN's editor had before.
  function look.numbers()
    vim.go.relativenumber = false
    for _, win in ipairs(vim.api.nvim_list_wins()) do vim.wo[win].relativenumber = false end
  end

  -- BAJEN has its own file tabs and status line, so Neovim's are hidden. Plugins turn them back on now and
  -- then, so this runs often. Neovim's tab pages (:tabnew) still show, once there are two.
  local lualine_hidden = false
  function look.bars()
    local lualine = package.loaded.lualine
    if not lualine_hidden and type(lualine) == 'table' and lualine.hide then
      lualine_hidden = true
      pcall(lualine.hide, { place = { 'statusline' } })
    end
    local bufferline = package.loaded['bufferline.config']
    if bufferline and bufferline.options then bufferline.options.auto_toggle_bufferline = false end
    -- Windows above each other get a thin line between them, where Neovim would put a status line.
    if vim.go.statusline ~= '%#WinSeparator#%=' then
      vim.go.statusline = '%#WinSeparator#%='
      vim.opt.fillchars:append({ stl = '─', stlnc = '─' })
    end
    if vim.o.laststatus ~= 0 then vim.o.laststatus = 0 end
    if vim.o.showtabline ~= 1 then vim.o.showtabline = 1 end
  end

  return look
end
