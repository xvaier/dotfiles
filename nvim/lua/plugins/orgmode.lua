local root = vim.fn.expand("~/Org")
local inbox = root .. "/inbox.org"
local journal = root .. "/journal.org"
vim.fn.mkdir(root, "p")

require("orgmode").setup({
  org_agenda_files = { root .. "/**/*.org" },
  org_agenda_start_on_weekday = false,
  org_default_notes_file = inbox,
  org_capture_templates = {
    t = { description = "Task", template = "* TODO %?\n%U" },
    n = { description = "Note", target = root .. "/%^{Note}.org", template = "* %?" },
    j = { description = "Journal", target = journal, datetree = true, template = "* %<%H:%M> %?" },
    p = { description = "Project task", target = root .. "/project-%^{Project}.org", template = "* TODO %?" },
  },
  ui = { menu = { handler = require("config.org-menu") } },
  mappings = {
    capture = { org_capture_finalize = "<prefix>w", org_capture_kill = "<prefix>q" },
    note = { org_note_finalize = "<prefix>w", org_note_kill = "<prefix>q" },
  },
  notifications = {
    enabled = true,
    reminder_time = 10,
    repeater_reminder_time = 10,
  },
})

vim.lsp.enable("org")

local fzf = require("fzf-lua")
vim.keymap.set("n", "<leader>of", function()
  fzf.files({ cwd = root, cmd = "rg --files -g '*.org'" })
end, { desc = "Find Org files" })
vim.keymap.set("n", "<leader>og", function()
  fzf.live_grep({ cwd = root, rg_opts = "--column --line-number --no-heading --color=always --smart-case -g '*.org'" })
end, { desc = "Search Org files" })
vim.keymap.set("n", "<leader>ob", function()
  vim.cmd.edit(inbox)
end, { desc = "Open Org inbox" })
vim.keymap.set("n", "<leader>oj", function()
  vim.cmd.edit(journal)
end, { desc = "Open journal" })
