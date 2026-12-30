import { formatProgramStatus, type ProgramStatus, type Terminal } from "@earendil-works/pi-tui";
import type { View } from "./board.ts";
import { interrupted, type Attempt } from "./project.ts";

const activity = { explore: "Exploring", implement: "Implementing", test: "Testing", review: "Reviewing", fix: "Fixing" };
const description = (a: Attempt) => `${a.task} · ${activity[a.role]}`;

function projectStatus(view: View, workers: Attempt[], paused: boolean): ProgramStatus {
  const { project, mode, runs } = view;
  if (mode === "recovery") return { state: "error", message: "Worker recovery required" };
  if (!project || view.error) return { state: "error", message: "Check project plan" };
  const remaining = project.tasks.filter(t => !t.accepted);
  const total = project.tasks.length;
  const progress = `${total - remaining.length}/${total} accepted`;
  if (workers.length) return { state: "working", message: workers.length === 1 ? description(workers[0]) : `${workers.length} workers · ${progress}` };
  if (total && !remaining.length) return { state: "done", message: progress };
  if (paused) return { state: "idle", message: `Paused · ${progress}` };
  const last = runs.at(-1);
  if (mode === "paused" && last?.result === "failed") {
    if (interrupted(last)) return { state: "idle", message: `${last.task} · ${last.role} interrupted` };
    return { state: "error", message: `${last.task} · ${last.role} failed` };
  }
  const blocked = remaining.find(t => t.blocked);
  if (blocked) return { state: "blocked", kind: "question", message: `${blocked.id} · Decision required` };
  if (mode === "paused") return { state: "blocked", kind: "permission", message: "Execution approval required" };
  return { state: "idle", message: total ? progress : "Drafting plan" };
}

// OSC 7501 allows at most 192 decoded bytes for a single-line title.
function title(text: string) {
  const clean = text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
  let result = "";
  for (const char of clean) {
    if (Buffer.byteLength(result + char) > 192) break;
    result += char;
  }
  return Buffer.from(result).toString("base64");
}

export function rexStatus(terminal: Terminal) {
  const original = terminal.setProgramStatus;
  let native: ProgramStatus = { app: "pi", state: "idle" };
  let project: ProgramStatus | undefined;
  let progress: number | undefined;
  let projectTitle = "";
  let last = "";
  const children = new Set<string>();

  function publish() {
    const status = project && (native.state === "done" || native.state === "idle") ? { app: "pi", ...project } : native;
    const showProgress = progress !== undefined && (status.state === "working" || status.state === "blocked");
    const extra = showProgress ? `title=${projectTitle}:progress=${progress}:` : "";
    const key = extra + JSON.stringify(status);
    if (key === last) return;
    last = key;
    // Keep Pi's cached root for terminal restarts. Its encoder omits titles and progress.
    original.call(terminal, status);
    if (extra) terminal.write(formatProgramStatus(status).replace("7501;", `7501;${extra}`));
  }
  // Pi reports completion per turn. Merge only its resting states, never dialogs or live turns.
  function report(status: ProgramStatus) {
    native = status;
    publish();
  }
  terminal.setProgramStatus = report;

  function child(id: string, status: ProgramStatus) {
    // Pi's encoder supports the root only. Add the OSC 7501 record ID to its escaped payload.
    if (!/^W\d{1,30}$/.test(id)) return;
    const label = status.message ? `title=${title(`${id} · ${status.message}`)}:` : "";
    terminal.write(formatProgramStatus(status).replace("7501;", `7501;id=implan/${id}:${label}`));
  }
  function remove(id: string) {
    child(id, { state: "clear" });
    children.delete(id);
  }
  return {
    update(view: View, workers: Attempt[], paused: boolean) {
      const tasks = view.project?.tasks ?? [];
      progress = tasks.length ? Math.floor(100 * tasks.filter(t => t.accepted).length / tasks.length) : undefined;
      projectTitle = title(`Implan · ${view.project?.title || "Project"}`);
      project = projectStatus(view, workers, paused);
      publish();
      for (const id of children) if (!workers.some(a => a.id === id)) remove(id);
      for (const a of workers) {
        if (children.has(a.id)) continue;
        child(a.id, { state: "working", app: "pi", message: description(a) });
        children.add(a.id);
      }
    },
    dispose() {
      for (const id of children) remove(id);
      if (terminal.setProgramStatus !== report) return;
      terminal.setProgramStatus = original;
      original.call(terminal, native.state === "done" ? { app: "pi", state: "idle" } : native);
    },
  };
}
