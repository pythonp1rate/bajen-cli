-- Runs inside the Neovim that BAJEN starts, before your own config, and changes no config files.
-- It tells BAJEN what's going on (open files, mode, cursor) and does what BAJEN asks (open, close, rename).
-- They talk over a private socket, one JSON message per line.

local uv = vim.uv or vim.loop
local socket = vim.env.BAJEN_SOCKET
local bridge, theme = vim.env.BAJEN_BRIDGE, vim.env.BAJEN_THEME
vim.env.BAJEN_SOCKET = nil -- a Neovim you start inside this one is just a normal Neovim
vim.env.BAJEN_BRIDGE = nil
vim.env.BAJEN_THEME = nil
if not socket then return end

-- BAJEN's colours (nvim-look.lua). If they can't load, Neovim simply keeps its own.
local has_look, look = pcall(function()
  return dofile(vim.fs.dirname(bridge) .. '/nvim-look.lua')(vim.json.decode(theme))
end)
if not has_look then look = nil end

local pipe = uv.new_pipe(false)
local ready = false  -- true once Neovim and your config have started
local waiting = {}   -- what BAJEN asked for before that
local seq = 0        -- number of the last thing BAJEN asked for that is done

local function send(message)
  if pipe and not pipe:is_closing() then pipe:write(vim.json.encode(message) .. '\n') end
end

-- A real file you can edit (not a file explorer, terminal, help page or popup).
local function is_file(buf)
  if not vim.api.nvim_buf_is_valid(buf) or not vim.bo[buf].buflisted or vim.bo[buf].buftype ~= '' then return false end
  local name = vim.api.nvim_buf_get_name(buf)
  return name ~= '' and not name:match('^%a[%w+.-]*://') and vim.fn.isdirectory(name) == 0
end

local function report()
  if look then look.bars(); look.blame() end
  local buf = vim.api.nvim_get_current_buf()
  local files = {}
  local untitled = 0 -- pages with text but no file name yet
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    if is_file(b) then
      table.insert(files, { path = vim.api.nvim_buf_get_name(b), modified = vim.bo[b].modified })
    elseif vim.bo[b].buflisted and vim.bo[b].buftype == '' and vim.bo[b].modified and vim.api.nvim_buf_get_name(b) == '' then
      untitled = untitled + 1
    end
  end
  local cursor = vim.api.nvim_win_get_cursor(0)
  local indent = vim.bo[buf].shiftwidth
  send({
    type = 'state',
    seq = seq,
    files = #files > 0 and files or vim.empty_dict(),
    untitled = untitled,
    current = is_file(buf) and vim.api.nvim_buf_get_name(buf) or nil,
    mode = vim.api.nvim_get_mode().mode,
    line = cursor[1],
    col = vim.fn.virtcol('.'),
    language = vim.bo[buf].filetype,
    tabs = not vim.bo[buf].expandtab,
    indent = indent > 0 and indent or vim.bo[buf].tabstop,
  })
end

-- Markdown text goes to BAJEN's preview.
local function report_text()
  local buf = vim.api.nvim_get_current_buf()
  if not is_file(buf) or not vim.tbl_contains({ 'md', 'mdx', 'markdown' }, vim.fn.expand('%:e'):lower()) then return end
  local text = table.concat(vim.api.nvim_buf_get_lines(buf, 0, -1, false), '\n')
  if #text > 2 * 1024 * 1024 then return end
  local ok = pcall(send, { type = 'text', path = vim.api.nvim_buf_get_name(buf), text = text })
  return ok
end

-- Errors and warnings from your language servers and linters, for BAJEN's Problems list.
local function report_problems()
  local items = {}
  for _, d in ipairs(vim.diagnostic.get(nil, { severity = { min = vim.diagnostic.severity.INFO } })) do
    if #items >= 1000 then break end
    if d.bufnr and is_file(d.bufnr) then
      table.insert(items, {
        path = vim.api.nvim_buf_get_name(d.bufnr), line = d.lnum + 1, col = d.col + 1, severity = d.severity,
        text = tostring(d.message):sub(1, 2000), source = d.source and tostring(d.source), code = d.code and tostring(d.code),
      })
    end
  end
  pcall(send, { type = 'problems', list = #items > 0 and items or vim.empty_dict() })
end

-- Many things can happen at once: report only once, right after.
local function later(run)
  local planned = false
  return function()
    if planned or not ready then return end
    planned = true
    vim.schedule(function() planned = false; run() end)
  end
end
local report_soon, report_text_soon, report_problems_soon = later(report), later(report_text), later(report_problems)

-- Files open in a normal window, never on top of a file explorer, terminal or popup.
local function go_to_file_window()
  if vim.fn.mode():match('^[tiR]') then vim.cmd.stopinsert() end
  local function normal(win)
    return vim.api.nvim_win_get_config(win).relative == '' and vim.bo[vim.api.nvim_win_get_buf(win)].buftype == ''
  end
  if normal(0) then return end
  local fixed = {}
  for _, win in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
    if normal(win) then vim.api.nvim_set_current_win(win); return end
    if vim.api.nvim_win_get_config(win).relative == '' then table.insert(fixed, win) end
  end
  if #fixed == 1 and vim.bo[vim.api.nvim_win_get_buf(fixed[1])].buftype == 'nofile' then
    vim.api.nvim_set_current_win(fixed[1]) -- a start screen: the file takes its place
  else
    vim.cmd('botright vnew')
  end
end

local function buffer_of(path)
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    if vim.api.nvim_buf_get_name(b) == path then return b end
  end
end

local actions = {}

function actions.open(m)
  go_to_file_window()
  if vim.api.nvim_buf_get_name(0) ~= m.path then vim.cmd.edit(vim.fn.fnameescape(m.path)) end
  if m.line then -- a search result: go to that line
    local last = vim.api.nvim_buf_line_count(0)
    vim.cmd("normal! m'") -- so Ctrl+O jumps back
    vim.api.nvim_win_set_cursor(0, { math.min(m.line, last), math.max(0, (m.col or 1) - 1) })
    vim.cmd('normal! zvzz')
  end
end

-- Files you had open last time: they get a tab, and are only read once you go to them.
function actions.add(m)
  for _, path in ipairs(m.paths) do vim.bo[vim.fn.bufadd(path)].buflisted = true end
end

-- BAJEN has already asked about unsaved changes. Windows that show the file stay, with another file in them.
function actions.close(m)
  local buf = buffer_of(m.path)
  if not buf then return end
  local other
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    if b ~= buf and is_file(b) then other = b end
  end
  other = other or vim.api.nvim_create_buf(true, false)
  for _, win in ipairs(vim.fn.win_findbuf(buf)) do vim.api.nvim_win_set_buf(win, other) end
  vim.api.nvim_buf_delete(buf, { force = true })
end

-- BAJEN renamed a file or folder on disk: open files follow, unsaved changes included.
function actions.rename(m)
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    local name = vim.api.nvim_buf_get_name(b)
    if is_file(b) and (name == m.from or vim.startswith(name, m.from .. '/')) then
      local modified = vim.bo[b].modified
      local lines = modified and vim.api.nvim_buf_get_lines(b, 0, -1, false)
      vim.api.nvim_buf_set_name(b, m.to .. name:sub(#m.from + 1))
      -- Read the file again under its new name, or Neovim refuses to save over it.
      vim.api.nvim_buf_call(b, function()
        local view = vim.fn.winsaveview()
        vim.cmd('silent edit!')
        if lines then vim.api.nvim_buf_set_lines(b, 0, -1, false, lines) end
        vim.fn.winrestview(view)
      end)
      local old = buffer_of(name)
      if old and old ~= b then pcall(vim.api.nvim_buf_delete, old, { force = true }) end
    end
  end
end

-- Saves every open file with changes, the same way :w does. BAJEN gets to know how it went.
function actions.save()
  local failed = {}
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    if is_file(b) and vim.bo[b].modified then
      local ok = pcall(vim.api.nvim_buf_call, b, function() vim.cmd('silent write') end)
      if not ok or vim.bo[b].modified then table.insert(failed, vim.fs.basename(vim.api.nvim_buf_get_name(b))) end
    end
  end
  send({ type = 'saved', failed = table.concat(failed, ', ') })
end

-- BAJEN changed files on disk (replace in all files): read them again. Files with unsaved changes stay as they are.
function actions.reload()
  local before = vim.o.autoread
  vim.o.autoread = true
  pcall(vim.cmd, 'silent checktime')
  vim.o.autoread = before
end

function actions.cd(m) vim.cmd.cd(vim.fn.fnameescape(m.path)) end

local function act(m)
  local ok, err = pcall(actions[m.type], m)
  seq = m.seq
  if not ok then send({ type = 'error', text = tostring(err):gsub('^.-(E%d+:)', '%1') }) end
  report()
  report_text()
end

local group = vim.api.nvim_create_augroup('bajen', {})
vim.api.nvim_create_autocmd({
  'BufEnter', 'BufAdd', 'BufDelete', 'BufWipeout', 'BufFilePost', 'BufModifiedSet', 'BufWritePost',
  'FileType', 'ModeChanged', 'CursorMoved', 'CursorMovedI', 'WinEnter',
}, { group = group, callback = report_soon })
vim.api.nvim_create_autocmd({ 'BufEnter', 'BufReadPost', 'TextChanged', 'TextChangedI' }, { group = group, callback = report_text_soon })
vim.api.nvim_create_autocmd({ 'DiagnosticChanged', 'BufDelete', 'BufWipeout', 'BufFilePost' }, { group = group, callback = report_problems_soon })
if look then
  -- After your config, so BAJEN's look wins at the start. A :colorscheme you type later still works.
  vim.api.nvim_create_autocmd('VimEnter', {
    group = group,
    nested = true,
    callback = function()
      if vim.json.decode(theme).light then vim.o.background = 'light' end
      look.colours(); look.numbers(); look.bars()
    end,
  })
  -- LazyVim loads its status line and tabs a moment later.
  vim.api.nvim_create_autocmd('User', { group = group, pattern = 'VeryLazy', callback = vim.schedule_wrap(look.bars) })
end
vim.api.nvim_create_autocmd('VimEnter', {
  group = group,
  callback = vim.schedule_wrap(function()
    ready = true
    report()
    report_text()
    report_problems()
    for _, m in ipairs(waiting) do act(m) end
    waiting = {}
  end),
})

-- Ctrl+S saves. If your config uses Ctrl+S for something, your config wins.
vim.keymap.set({ 'n', 'i', 'x' }, '<C-s>', '<cmd>update<cr>', { desc = 'Save' })

pipe:connect(socket, function(err)
  if err then return end
  local rest = ''
  pipe:read_start(function(read_err, data)
    if read_err or not data then
      if not pipe:is_closing() then pipe:close() end
      return
    end
    rest = rest .. data
    while true do
      local stop = rest:find('\n', 1, true)
      if not stop then break end
      local line = rest:sub(1, stop - 1)
      rest = rest:sub(stop + 1)
      vim.schedule(function()
        local m = vim.json.decode(line)
        if m.type == 'theme' then -- you chose another theme
          vim.schedule(function()
            local ok, new = pcall(function() return dofile(vim.fs.dirname(bridge) .. '/nvim-look.lua')(m.theme) end)
            if not ok then return end
            look = new
            vim.o.background = m.theme.light and 'light' or 'dark'
            look.colours(); look.numbers(); look.bars()
          end)
        elseif ready then act(m) else table.insert(waiting, m) end
      end)
    end
  end)
end)
