-- Follow the master pipeline of the MRs I merged, with bin/merge-watch. One
-- watcher covers every project. It shows a merged MR as activity once its
-- pipeline passes, and keeps it there until the MR is marked as done.

local term = require("terminal")
local watch = term.bin .. "merge-watch"

rex.action{
  name  = "merge_watch",
  title = "Watch Pipelines of MRs I Merged",
  run   = function()
    -- One watcher at a time: go to it if it's already running somewhere
    local running = rex.exec({ watch, "pane" })
    if running and running.ok then
      local session_id, block_id = running.stdout:match("^(%S+)\n(%S+)")
      if not block_id then error("merge-watch is running outside Rex", 0) end
      local _, err = rex.call("session.focus_block", { session_id = session_id, block_id = block_id })
      if err ~= nil then error(err, 0) end
      rex.client.queue("session.select", { session_id = session_id })
      return
    end

    local _, err = rex.session.new_window{
      window_label = "merges",
      focus        = true,
      layout       = rex.layout.block{
        flavor  = term.shell,
        label   = "merges",
        -- Outside any repository, so glab uses its default GitLab host
        options = { command = { watch }, cwd = os.getenv("HOME") },
      },
    }
    if err ~= nil then error(err, 0) end
  end,
}

rex.action{
  name  = "merge_done",
  title = "Mark a Merged MR as Done…",
  run   = function()
    local listed, err = rex.exec({ watch, "list" })
    if not listed then error(err, 0) end
    local merged = rex.json.decode(listed.stdout) or {}
    if #merged == 0 then error("no merged MRs are being followed", 0) end

    local items = {}
    for _, mr in ipairs(merged) do
      table.insert(items, {
        id       = mr.key,
        title    = mr.short .. "  " .. mr.title,
        subtitle = mr.summary,
        detail   = mr.age,
        icon     = "branch",
      })
    end
    local key = rex.ui.pick{
      title       = "Mark merged MR as done",
      placeholder = "Filter merged MRs",
      items       = items,
    }
    if key == nil then return end

    local marked = rex.exec({ watch, "done", key })
    if not (marked and marked.ok) then error("could not mark " .. key .. " as done", 0) end
  end,
}

rex.bind("ctrl+space>shift+m", "merge_watch")
rex.bind("ctrl+space>shift+d", "merge_done")
