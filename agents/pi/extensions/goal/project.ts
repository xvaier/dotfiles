import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const journal = "other/.runs.json";
export const ledger = "other/.costs.json";
const sizeLimit = (name: string) => name === journal || name === ledger ? 8_000_000 : 48_000;
export const documentName = /^(?:overview|other|(?:milestones|other)\/[a-zA-Z0-9_-]+)\.md$/;
export const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
export function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10000 }).trimEnd();
}

function ignored(cwd: string) {
  return spawnSync("git", ["check-ignore", "-q", "--", ".implan/"], { cwd }).status === 0;
}

export function privateProject(cwd: string, init = false) {
  if (git(cwd, "rev-parse", "--show-prefix")) throw Error("Start Pi at the Git root.");
  if (git(cwd, "ls-files", "--", ".implan")) throw Error("Refusing tracked .implan files.");
  if (!ignored(cwd) && init) {
    const file = resolve(cwd, git(cwd, "rev-parse", "--git-path", "info/exclude"));
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Unsafe Git exclude file");
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, "\n/.implan/\n");
  }
  if (!ignored(cwd)) throw Error("Ignore /.implan/ before planning.");
  for (const name of ["", "milestones", "other"]) {
    const dir = join(cwd, ".implan", name);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat && init) mkdirSync(dir, { mode: 0o700 });
    else if (!stat?.isDirectory()) throw Error(`Expected directory: ${dir}`);
  }
  if (init) {
    for (const [name, title] of [["overview.md", "Project"], ["other.md", "Inbox"]]) {
      if (read(cwd, name) === undefined) save(cwd, name, `# ${title}\n`, undefined);
    }
  }
}

export function pathFor(cwd: string, name: string) {
  if (!documentName.test(name) && name !== journal && name !== ledger && name !== ".owner") throw Error("Invalid planning path");
  const root = join(cwd, ".implan");
  const path = join(root, name);
  if (!lstatSync(root).isDirectory() || !lstatSync(dirname(path)).isDirectory()) throw Error("Unsafe planning directory");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.size > sizeLimit(name))) {
    throw Error(`Unsafe or oversized file: ${name}`);
  }
  return path;
}

export function read(cwd: string, name: string) {
  const path = pathFor(cwd, name);
  return lstatSync(path, { throwIfNoEntry: false }) ? readFileSync(path, "utf8") : undefined;
}

export function save(cwd: string, name: string, text: string, expected: string | undefined) {
  const path = pathFor(cwd, name);
  if (Buffer.byteLength(text) > sizeLimit(name)) throw Error(`Too large: ${name}`);
  const temp = `${path}.${randomUUID()}`;
  writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
  try {
    if (read(cwd, name) !== expected) throw Error(`${name} changed. Read it again.`);
    renameSync(temp, path);
  } finally { rmSync(temp, { force: true }); }
}

export type Role = "explore" | "implement" | "review" | "fix" | "test";
export type Attempt = {
  id: string; task: string; role: Role; ticket: string; start: number; pid?: number;
  spec: string; branch: string; inPlace?: boolean; paths?: string[]; candidate?: string; result: "running" | "failed" | "returned" | "changes" | "passed" | "accepted";
  report: string; end?: number; interrupted?: boolean; cost?: number; partialCost?: boolean;
};
export type Task = {
  id: string; title: string; file: string; line: number; checked: boolean; accepted: boolean;
  needs: string[]; related: string[]; files: string[]; check: string; blocked: string; decision: string; ticket: string; spec: string;
};
export type Project = ReturnType<typeof load>;
const heading = (text: string) => text.match(/^# (.+)$/m)?.[1]?.trim() || "Untitled";
const split = (s = "") => s.split(/[\s,]+/).filter(Boolean);

export function load(cwd: string, attempts: Attempt[]) {
  const overview = read(cwd, "overview.md") ?? "";
  const inbox = read(cwd, "other.md") ?? "";
  const tasks = new Map<string, Task>();
  const scope = [overview];
  const milestones = [...overview.matchAll(/\]\((milestones\/[\w-]+\.md)\)/g)].map(([, file]) => {
    const text = read(cwd, file);
    if (!text) throw Error(`Missing ${file}`);
    scope.push(file, text.replace(/^# .+$/m, "").replace(/^- \[[xX]\]/gm, "- [ ]"));
    const items: Task[] = [];
    const lines = text.split(/\r?\n/);
    for (const [line, row] of lines.entries()) {
      if (!row.startsWith("- [")) continue;
      const match = row.match(/^- \[([ xX])\] ([A-Za-z][\w-]*) (\S.*)$/);
      if (!match) throw Error(`${file}:${line + 1} expected - [ ] ID Title`);
      const [, mark, id, title] = match;
      if (tasks.has(id)) throw Error(`Duplicate task ${id}`);
      const fields = new Map<string, string>();
      for (let i = line + 1; /^\s+\S/.test(lines[i] ?? ""); i++) {
        const field = lines[i].match(/^\s+(Needs|Related|Files|Check|Blocked|Decision|Ticket):\s*(.*)$/);
        if (!field) {
          if (/^\s+\w+:/.test(lines[i]) && !/^\s+Evidence:/.test(lines[i])) throw Error(`${id}: unknown field ${lines[i].trim().split(":")[0]}`);
          continue;
        }
        if (!field[2].trim()) throw Error(`${id}: empty ${field[1]}`);
        if (fields.has(field[1])) throw Error(`${id}: duplicate ${field[1]}`);
        fields.set(field[1], field[2].trim());
      }
      const files = (fields.get("Files") || "").split(",").map(s => s.trim()).filter(Boolean);
      for (const path of files) {
        if (path.split("/").some(p => !p || /^(?:\.|\.\.|\.git|\.implan)$/i.test(p)) || /[\x00-\x1f*?]/.test(path)) throw Error(`${id}: invalid path ${path}`);
      }
      const task: Task = { id, title, file, line, checked: mark !== " ", accepted: false, files,
        needs: split(fields.get("Needs")), related: split(fields.get("Related")), check: fields.get("Check") || "",
        blocked: fields.get("Blocked") || "", decision: fields.get("Decision") || "", ticket: fields.get("Ticket") || "", spec: "" };
      tasks.set(id, task);
      items.push(task);
    }
    return { title: heading(text), file, items };
  });
  function visit(task: Task, chain: string[]) {
    if (task.spec) return;
    if (chain.includes(task.id)) throw Error(`Cycle: ${[...chain, task.id].join(" → ")}`);
    for (const id of [...task.needs, ...task.related]) if (!tasks.has(id)) throw Error(`${task.id}: unknown task ${id}`);
    const parents = task.needs.map(id => tasks.get(id)!);
    for (const parent of parents) visit(parent, [...chain, task.id]);
    task.ticket ||= parents[0]?.ticket ?? task.id;
    if (!/^[a-zA-Z][\w-]*$/.test(task.ticket)) throw Error(`Invalid ticket: ${task.ticket}`);
    if (parents.some(p => p.ticket !== task.ticket)) throw Error(`${task.id}: use one Ticket: for dependent work so all changes are visible`);
    task.spec = hash(JSON.stringify([task.id, task.title, task.ticket, task.check, task.decision, task.files, parents.map(p => p.spec)]));
    const last = attempts.findLast(a => a.task === task.id && a.role !== "explore");
    task.accepted = task.checked && !task.blocked && parents.every(p => p.accepted) && last?.spec === task.spec
      && last.role === "review" && last.result === "accepted" && !!last.candidate && /^PASS\n\S/.test(last.report);
  }
  for (const task of tasks.values()) visit(task, []);
  return { title: heading(overview), scope: hash(JSON.stringify(scope)), milestones, tasks: [...tasks.values()], inbox: inbox.match(/^- \[ \]/gm)?.length ?? 0 };
}

export function interrupted(a: Attempt) {
  // Older receipts recorded interruptions only in the report.
  return a.result === "failed" && (a.interrupted || /^(?:Error: )?Interrupted[;.]/.test(a.report));
}

export function state(task: Task, project: Project, runs: Attempt[]) {
  if (task.accepted) return "✓ accepted";
  const last = runs.findLast(a => a.task === task.id);
  if (last?.result === "running") return `◉ ${last.role} · ${last.id}`;
  if (task.blocked) return `? ${task.blocked}`;
  const needs = task.needs.filter(id => !project.tasks.some(t => t.id === id && t.accepted));
  if (needs.length) return `← ${needs.join(" ")}`;
  if (last?.spec === task.spec && interrupted(last)) return `! ${last.role} interrupted`;
  if (last?.spec === task.spec && last.result !== "accepted") return `${last.role} · ${last.result}`;
  return task.checked ? "! unverified" : "○ ready";
}
