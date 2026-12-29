local Date = require("orgmode.objects.date")
local weekdays = { "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday" }

local function suggestions(query)
  local today = Date.today()
  local items = {}
  local function add(name, date)
    if vim.startswith(name, query) then
      local stamp = "<" .. date:to_string() .. ">"
      table.insert(items, { word = stamp, abbr = "@" .. name, menu = stamp, dup = 1 })
    end
  end

  if query:match("^[+-]%d%d?%d?%d?[dwmy]$") then
    add(query, today:adjust(query))
  else
    add("today", today)
    add("tomorrow", today:adjust("+1d"))
    add("yesterday", today:adjust("-1d"))
    add("now", Date.now())
    add("nextweek", today:adjust("+1w"))
    add("nextmonth", today:adjust("+1m"))
    local weekday = tonumber(today:format("%w"))
    for days = 1, 7 do
      add(weekdays[(weekday + days) % 7 + 1], today:add({ day = days }))
    end
  end
  return items
end

return function(before)
  local query = before:match("^@([%w+-]*)$") or before:match("%s@([%w+-]*)$")
  if not query then
    return false
  end
  local items = suggestions(query:lower())
  if #items > 0 then
    local buf = vim.api.nvim_get_current_buf()
    vim.schedule(function()
      if
        vim.api.nvim_get_current_buf() == buf
        and vim.fn.mode() == "i"
        and vim.api.nvim_get_current_line():sub(1, vim.fn.col(".") - 1) == before
      then
        vim.fn.complete(#before - #query, items)
      end
    end)
  end
  return true
end
