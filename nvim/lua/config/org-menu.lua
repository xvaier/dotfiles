return function(menu)
  local lines, keys = {}, {}
  local width = vim.fn.strdisplaywidth(menu.title)
  local function add(line)
    lines[#lines + 1] = line
    width = math.max(width, vim.fn.strdisplaywidth(line))
  end

  local separators = {}
  for _, item in ipairs(menu.items) do
    if item.key then
      add(" " .. item.key .. "  " .. item.label .. " ")
      keys[item.key] = item.action
    else
      add("")
      separators[#separators + 1] = #lines
    end
  end
  add(" " .. menu.prompt .. " · Esc to close ")
  width = math.max(1, math.min(width, vim.o.columns - 4))
  for _, row in ipairs(separators) do
    lines[row] = string.rep("─", width)
  end

  local buf = vim.api.nvim_create_buf(false, true)
  vim.bo[buf].bufhidden = "wipe"
  vim.api.nvim_buf_set_lines(buf, 0, -1, false, lines)
  local win = vim.api.nvim_open_win(buf, false, {
    relative = "editor",
    anchor = "SW",
    row = math.max(1, vim.o.lines - vim.o.cmdheight - 1),
    col = 1,
    width = width,
    height = math.min(#lines, math.max(1, vim.o.lines - vim.o.cmdheight - 3)),
    style = "minimal",
    border = "rounded",
    title = { { " " .. menu.title .. " ", "Title" } },
    zindex = 60,
  })
  local ns = vim.api.nvim_create_namespace("org-menu")
  for row, item in ipairs(menu.items) do
    local opts = item.key and { hl_group = "Special", end_col = 1 + #item.key }
      or { hl_group = "FloatBorder", end_col = #lines[row] }
    vim.api.nvim_buf_set_extmark(buf, ns, row - 1, item.key and 1 or 0, opts)
    if item.key and item.hl then
      vim.api.nvim_buf_set_extmark(buf, ns, row - 1, 3 + #item.key, {
        hl_group = item.hl,
        end_col = #lines[row],
      })
    end
  end
  vim.api.nvim_buf_set_extmark(buf, ns, #lines - 1, 0, { hl_group = "Comment", end_col = #lines[#lines] })

  vim.cmd.redraw()
  local ok, key = pcall(vim.fn.getcharstr)
  if vim.api.nvim_win_is_valid(win) then
    vim.api.nvim_win_close(win, true)
  end
  if ok and keys[key] then
    return keys[key]()
  end
end
