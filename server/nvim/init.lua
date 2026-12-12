-- Resolve the symlink to load shared settings without loading desktop plugins.
local init = vim.fn.resolve(vim.fn.stdpath("config") .. "/init.lua")
local dotfiles = vim.fn.fnamemodify(init, ":h:h:h")
dofile(dotfiles .. "/nvim/lua/config/options.lua")

-- Keep normal yanks independent of a system clipboard provider on headless hosts.
vim.opt.clipboard = ""
vim.opt.termguicolors = true
vim.cmd.colorscheme("habamax")

vim.api.nvim_create_autocmd("TextYankPost", {
  callback = function()
    local highlight = vim.hl or vim.highlight
    highlight.on_yank()
  end,
})
