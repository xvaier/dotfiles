import { getMarkdownTheme, type ExtensionContext, type Theme } from "@earendil-works/pi-coding-agent";
import { Markdown, getKeybindings, truncateToWidth, visibleWidth, wrapTextWithAnsi, type TUI } from "@earendil-works/pi-tui";
import { dollars, type ProjectCost } from "./costs.ts";
import { interrupted, state, type Attempt, type Project, type Task } from "./project.ts";

export type View = { project?: Project; runs: Attempt[]; mode: string; error?: string; cost?: ProjectCost };
const clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
const count = (items: Task[]) => `${items.filter(t => t.accepted).length}/${items.length}`;
function pair(left: string, right: string, width: number) {
  const space = Math.max(1, width - visibleWidth(right) - 1);
  const start = truncateToWidth(left, space);
  return truncateToWidth(start + " ".repeat(Math.max(1, width - visibleWidth(start) - visibleWidth(right))) + right, width);
}

export function strip(view: View, theme: Theme, width: number, hint = "") {
  const { project: p, mode, error, runs } = view;
  const live = runs.filter(a => a.result === "running");
  const label = theme.fg("border", "── ") + theme.fg("accent", hint ? "▾ /plan " : "▸ /plan ");
  const help = hint && width >= visibleWidth(label + hint) + 4 ? theme.fg("muted", ` ${hint}`) : "";
  const lines = [label + theme.fg("border", "─".repeat(Math.max(0, width - visibleWidth(label + help)))) + help];
  if (!p || error) lines.push(theme.fg("warning", `! Implan · ${clean(error || mode)}`));
  else {
    const done = p.tasks.filter(t => t.accepted).length;
    const n = Math.floor(10 * done / Math.max(1, p.tasks.length));
    const bar = width < 65 ? "" : theme.fg("success", "━".repeat(n)) + theme.fg("dim", "─".repeat(10 - n)) + " ";
    const active = p.milestones.find(m => m.items.some(t => live.some(a => a.task === t.id)))
      ?? p.milestones.find(m => m.items.some(t => !t.accepted));
    const cost = view.cost;
    const estimate = cost ? `Project ~${dollars(cost.pm + cost.workers)}${cost.partial ? " partial" : ""}` : "";
    const compact = width >= 68 && !hint && cost ? `  ${estimate}` : "";
    const milestone = active && !hint && width >= 52 + compact.length ? `  ${truncateToWidth(clean(active.title), Math.max(9, width - 60 - compact.length))} ${count(active.items)}` : "";
    const blocked = p.tasks.filter(t => t.blocked).length;
    const status = blocked && mode !== "recovery" ? `? ${blocked} blocked · ${mode}` : mode;
    const totals = `${count(p.tasks)}${milestone}` + theme.fg("dim", compact);
    const title = width < 42 ? "" : theme.fg("accent", truncateToWidth(clean(p.title), Math.min(24, Math.max(1, width - visibleWidth(totals + bar + status) - 4)))) + "  ";
    lines.push(pair(title + bar + totals, theme.fg(blocked || mode === "paused" ? "warning" : "muted", status), width));
    if (hint && cost) lines.push(...wrapTextWithAnsi(theme.fg("muted", `${estimate}  ·  PM ${dollars(cost.pm)}  ·  Workers ${dollars(cost.workers)}`), width));
  }
  if (p && mode === "paused") {
    const stopped = runs.findLast(a => interrupted(a) && p.tasks.some(t => !t.accepted && t.id === a.task && t.spec === a.spec)
      && runs.findLast(r => r.task === a.task && r.role !== "explore") === a);
    if (stopped) {
      const resume = stopped.inPlace ? "/plan run here" : "/plan run";
      lines.push(theme.fg("warning", `! ${stopped.id} · ${stopped.task} ${stopped.role} interrupted · inspect edits before ${resume}`));
    }
  }
  for (const job of live) {
    const seconds = Math.max(0, Math.floor((Date.now() - job.start) / 1000));
    const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    const title = p?.tasks.find(t => t.id === job.task)?.title ?? "Project scout";
    lines.push(pair(theme.fg("accent", `◉ ${job.id}`) + `  ${job.task}  ${job.role} · ${clean(title)}`,
      theme.fg("dim", mode === "recovery" ? "unknown" : !job.pid ? "starting" : width >= 40 ? elapsed : ""), width));
  }
  return lines.map(line => truncateToWidth(line, width));
}

export function board(ctx: ExtensionContext, tui: TUI, theme: Theme, current: () => View) {
  let selected = 0, detail = false, offset = 0;
  let focus = "", inspecting = false, maxOffset = 0, savedOffset = 0;
  let markdown: Markdown | undefined;
  const history = () => {
    const { project, runs } = current();
    const id = project?.tasks[selected]?.id;
    return runs.filter(a => a.task === id).reverse();
  };

  function handoff(a: Attempt, width: number, cursor: string) {
    const time = new Date(a.start).toTimeString().slice(0, 5);
    const seconds = Math.max(0, Math.floor(((a.end ?? Date.now()) - a.start) / 1000));
    const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    const result = interrupted(a) ? "interrupted" : a.result === "changes" && width >= 40 ? "changes requested" : a.result;
    const color = a.result === "failed" || a.result === "changes" ? "warning"
      : a.result === "passed" || a.result === "accepted" ? "success" : a.result === "running" ? "accent" : "muted";
    const stamp = width >= 54 ? theme.fg("dim", `${time}  `) : "";
    const left = cursor + stamp + theme.fg("accent", clean(a.id).padEnd(5)) + clean(a.role).padEnd(11) + theme.fg(color, clean(result));
    return pair(left, width >= 54 && (a.end || a.result === "running") ? theme.fg("dim", elapsed) : "", width);
  }
  let unsubscribe: (() => void) | undefined;

  function collapse() {
    unsubscribe?.();
    unsubscribe = undefined;
    detail = inspecting = false;
    markdown = undefined;
    focus = "";
    offset = 0;
    tui.requestRender();
  }

  function toggle() {
    if (unsubscribe) return collapse();
    unsubscribe = ctx.ui.onTerminalInput(data => {
      if (tui.hasOverlay() || ctx.ui.getEditorText()) return;
      const keys = getKeybindings();
      if (keys.matches(data, "tui.select.cancel")) {
        if (inspecting) {
          inspecting = false;
          markdown = undefined;
          offset = savedOffset;
        } else if (detail) {
          detail = false;
          focus = "";
          offset = 0;
        } else collapse();
      } else if (keys.matches(data, "tui.select.confirm")) {
        if (!current().project?.tasks.length) return;
        if (!detail) {
          detail = true;
          focus = history()[0]?.id ?? "";
        } else if (focus && !inspecting) {
          savedOffset = offset;
          inspecting = true;
        }
        else return;
        offset = 0;
      } else {
        const delta = keys.matches(data, "tui.select.up") ? -1 : keys.matches(data, "tui.select.down") ? 1 : 0;
        if (!delta) return;
        if (detail) {
          const attempts = history();
          const index = attempts.findIndex(a => a.id === focus);
          if (!inspecting && attempts[index + delta] && (delta < 0 || offset >= maxOffset)) {
            focus = attempts[index + delta].id;
          } else offset = Math.max(0, Math.min(maxOffset, offset + delta));
        } else selected = Math.max(0, Math.min((current().project?.tasks.length ?? 0) - 1, selected + delta));
      }
      tui.requestRender();
      return { consume: true };
    });
    tui.requestRender();
  }

  return {
    toggle, collapse, dispose: collapse,
    invalidate() { markdown?.invalidate(); },
    render(width: number) {
      const view = current();
      if (!unsubscribe) return strip(view, theme, width);
      const { project: p, runs } = view;
      selected = Math.min(selected, Math.max(0, (p?.tasks.length ?? 0) - 1));
      const task = p?.tasks[selected];
      if (!task) detail = false;
      const attempts = detail ? history() : [];
      const active = attempts.find(a => a.id === focus) ?? attempts[0];
      if (focus !== active?.id) {
        markdown = undefined;
        inspecting = false;
        focus = active?.id ?? "";
      }
      const hint = width < 52 ? "↑↓  ↵  Esc" : !detail ? "↑↓ select   Enter inspect   Esc collapse"
        : inspecting || !active ? "↑↓ scroll   Esc back" : "↑↓ select   Enter report   Esc back";
      const head = strip(view, theme, width, hint);
      if (detail && task && p) {
        const status = inspecting || attempts.length || task.blocked ? "" : clean(state(task, p, runs));
        head.splice(1, head.length, pair(theme.fg("accent", clean(`${task.id}  ${task.title}`)),
          width >= 52 ? theme.fg("muted", status) : "", width));
        if (inspecting && active) head.push(handoff(active, width, ""));
      }
      const rows: string[] = [];
      const height = Math.max(1, Math.floor(tui.terminal.rows * 0.6) - head.length);
      let index = 0;
      if (detail && task && p) {
        if (inspecting && active) {
          const location = active.inPlace ? "in-place" : active.branch;
          const estimate = active.cost === undefined ? "" : `~${dollars(active.cost)}${active.partialCost ? " partial" : ""}`;
          const meta = [location, active.candidate?.slice(0, 8), active.pid && `PID ${active.pid}`, estimate].filter(Boolean).join("  ·  ");
          if (meta) rows.push(...wrapTextWithAnsi(theme.fg("dim", clean(meta)), width), "");
          if (active.report) {
            const text = active.report.split("\n").map(clean).join("\n");
            markdown ??= new Markdown(text, 0, 0, getMarkdownTheme());
            rows.push(...markdown.render(Math.max(1, width)));
          } else rows.push(theme.fg("muted", active.result === "running" ? "Waiting for worker report…" : "No report."));
        } else {
          const field = (label: string, value?: string) => {
            if (!value) return;
            const indent = width < 24 ? 0 : 10;
            if (!indent && label) rows.push(theme.fg("muted", label));
            wrapTextWithAnsi(clean(value), Math.max(1, width - indent)).forEach((line, i) => {
              rows.push(theme.fg("muted", (i || !indent ? "" : label).padEnd(indent)) + line);
            });
          };
          field("Blocked", task.blocked);
          field("Check", task.check);
          field("Decision", task.decision);
          task.files.forEach((file, i) => field(i ? "" : "Files", file));
          field("Ticket", task.ticket);
          field("Needs", task.needs.join(" "));
          field("Unlocks", p.tasks.filter(t => t.needs.includes(task.id)).map(t => t.id).join(" "));
          field("Related", task.related.join(" "));
          field("Plan", task.file);
          if (attempts.length) {
            rows.push("", theme.fg("accent", "Handoffs") + theme.fg("dim", `  ${attempts.length}`));
            for (const a of attempts) {
              const line = handoff(a, width, a === active ? "› " : "  ");
              if (a === active) index = rows.length;
              rows.push(a === active ? theme.bg("selectedBg", line) : line);
            }
          }
        }
        // Scroll long task fields first, then move the selection through the history.
        const end = inspecting || !active ? rows.length : index + 1;
        maxOffset = Math.max(0, end - height);
        offset = !inspecting && active && active !== attempts[0] ? maxOffset : Math.min(offset, maxOffset);
      } else if (p) {
        for (const m of p.milestones) {
          rows.push(pair(theme.fg("accent", `▾ ${clean(m.title)}`), count(m.items), width));
          for (const t of m.items) {
            if (t === task) index = rows.length;
            const status = truncateToWidth(clean(state(t, p, runs)), Math.floor(width / 2));
            const line = pair(clean(`${t === task ? "›" : " "} ${t.id}  ${t.title}`), theme.fg(t.accepted ? "success" : t.blocked ? "warning" : "muted", status), width);
            rows.push(t === task ? theme.bg("selectedBg", line) : line);
          }
        }
        if (!p.tasks.length) rows.push("Describe the project in chat to draft milestones.");
        rows.push("", theme.fg("dim", `Other · ${p.inbox} unplanned`));
        offset = Math.max(0, Math.min(rows.length - height, index - Math.floor(height / 2)));
      }
      return [...head, ...rows.slice(offset, offset + height)].map(s => truncateToWidth(s, width));
    },
  };
}
