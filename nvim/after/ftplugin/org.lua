vim.b.manual_lsp_completion = true

local function complete_date(char)
  local before = vim.api.nvim_get_current_line():sub(1, vim.fn.col(".") - 1)
  return require("config.org-dates")(before .. char)
end

local autocmd = vim.api.nvim_create_autocmd("InsertCharPre", {
  buffer = 0,
  callback = function()
    complete_date(vim.v.char)
  end,
})

vim.keymap.set("i", "<C-Space>", function()
  if not complete_date("") then
    vim.lsp.completion.get()
  end
end, { buffer = true, desc = "Trigger Org completion" })

vim.b.undo_ftplugin = table.concat({
  vim.b.undo_ftplugin or "",
  "unlet! b:manual_lsp_completion",
  'lua vim.keymap.del("i", "<C-Space>", { buffer = true }); vim.api.nvim_del_autocmd(' .. autocmd .. ')',
}, " | ")
