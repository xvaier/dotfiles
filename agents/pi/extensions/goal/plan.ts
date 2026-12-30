import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";

export const PLAN = ".plan/plan.md";
export const DRAFT = `Plan only. Inspect the project, then write ${PLAN}. Do not implement anything.
Make it concise and usable in a fresh session. Include the objective, scope, constraints and key paths.
Start with # <objective>. Use ordered ## Gate 1: <name> headings, each with a Markdown checklist (- [ ]), a concrete exit check and an empty Evidence: line. Keep the file under 12000 characters.
Include key facts, decisions with reasons, blockers and the next action. No secrets or transcripts.
Summarize the plan and stop. Tell the user to review the file and use /plan run to approve execution.`;

export const RUN = `Read ${PLAN} from disk and reconcile it with the checkout. Resume at the first unverified gate.
You alone maintain the plan. Update checkboxes as work lands. Record key facts, decisions and reasons, blockers and the next action as you go. Keep it short enough to resume after compaction.
Preserve the gate headings and order. Confirm that concrete results satisfy each gate's exit check and record them on its Evidence: line before advancing. Continue through all gates without asking again unless blocked, scope changes or a decision or permission is needed. Then record the blocker and stop. Normal approval rules still apply. Report final checks and remaining risks.`;

export const DRAFT_DELEGATION = `Start with a read-only delegate call (edits: []) before broad repository exploration. Ask for relevant files, constraints and recommended gates, not file contents. Use the report to write the plan yourself. For each gate, name the expected files to change, any dependency on an earlier gate and the exit check so it can be handed off without this conversation.`;

export const RUN_DELEGATION = `Coordinate rather than implement. After reading the plan, use delegate for any substantial checkout investigation and for implementation. Hand off the first unverified gate (or its next testable slice) before doing its work yourself. Wait for the report and verify the result before briefing the next worker; dependent tasks should run sequentially, even when they touch the same files. Only parallelize independent assignments with disjoint edits.
Give each fresh worker one objective, exact edit paths, relevant constraints, the exit check and only the prior findings it needs. Do not share the full plan or transcript. Keep user decisions and plan updates here. Review the worker's test evidence and inspect targeted diffs; use the coordinator shell only for concise checks, not implementation. Don't redo the worker's investigation or pull its raw logs into this thread. If a worker fails, check for partial edits before retrying or narrowing the handoff. If delegation cannot proceed, record the blocker instead of silently implementing here.`;

export const DELEGATION = `If delegate is available, use it for verbose investigation, independent review or self-contained edits where a short report saves context. Keep small or tightly coupled work local. Give only relevant paths, constraints and one testable objective, never the full plan or transcript. Workers share this checkout: run at most two calls in parallel, only for independent tasks with disjoint edits. Do not touch their files while they work. Inspect their changes and verify claims; a failed worker may have made partial edits.`;

const assignment = Type.Object({
  objective: Type.String({ minLength: 1, maxLength: 2000 }),
  context: Type.String({ description: "Relevant paths and constraints", minLength: 1, maxLength: 2000 }),
  edits: Type.Array(Type.String({ minLength: 1 }), { description: "Exact project files this worker may edit, [] for read-only" }),
  verify: Type.String({ description: "How to check the result", minLength: 1, maxLength: 500 }),
});

export function checkPlan(cwd: string) {
  const dir = lstatSync(join(cwd, ".plan"), { throwIfNoEntry: false });
  if (dir && !dir.isDirectory()) throw new Error("Expected .plan to be a directory, not a link or file.");
  const file = lstatSync(join(cwd, PLAN), { throwIfNoEntry: false });
  if (file && (!file.isFile() || file.nlink > 1)) throw new Error(`Expected a regular ${PLAN}, not a link or special file.`);
  return file;
}

export function readPlan(cwd: string) {
  const file = checkPlan(cwd);
  if (!file) throw new Error(`No ${PLAN}. Use /plan <task> first.`);
  if (file.size > 48000) throw new Error(`Shorten ${PLAN} to 12000 characters.`);
  const text = readFileSync(join(cwd, PLAN), "utf8");
  if (text.length > 12000) throw new Error(`Shorten ${PLAN} to 12000 characters.`);
  const gates = text.split(/^##[ \t]+/m).slice(1).filter(section => /^Gate\b/i.test(section));
  if (!gates.length) throw new Error(`Expected ## Gate headings in ${PLAN}.`);
  const headings = gates.map(section => section.split("\n", 1)[0].trim());
  const open = gates.findIndex(section => !/^\s*- \[x\]/im.test(section) || /^\s*- \[ \]/m.test(section)
    || !/^Evidence:[ \t]*\S/im.test(section));
  const recorded = open === -1 ? gates.length : open;
  const objective = text.match(/^# (.+)$/m)?.[1] ?? PLAN;
  return { text, headings, objective, recorded };
}

async function worker(pi: ExtensionAPI, ctx: ExtensionToolContext, session: string, task: Static<typeof assignment>, signal?: AbortSignal) {
  const prompt = `Work only on this assignment in a shared checkout. Leave others' changes alone. Do not delegate, modify .plan, commit or push. Report blockers instead of expanding scope.
Objective: ${task.objective}
Context: ${task.context}
Allowed edits: ${task.edits.length ? JSON.stringify(task.edits) : "none (read-only)"}
Verify: ${task.verify}
Return at most 200 words: findings or changed paths, exact check commands and their outcomes, and any blockers or facts the next worker needs. No raw logs.`;
  const allowed = ["read", "grep", "find", "ls"];
  if (task.edits.length) allowed.push("bash", "edit", "write");
  const tools = pi.getActiveTools().filter(name => allowed.includes(name));
  if (!tools.length) throw new Error("No worker tools available");
  const args = ["-p", "--no-session", "--no-mcp", "--tools", tools.join(",")];
  if (ctx.model) args.push("--model", `${ctx.model.provider}/${ctx.model.id}`);
  if (ctx.thinkingLevel) args.push("--thinking", ctx.thinkingLevel);

  const dir = mkdtempSync(join(tmpdir(), "pi-plan-"));
  try {
    writeFileSync(join(dir, "brief"), prompt);
    // Pass only fixed shell code and argv through Rex, not the assignment text.
    const result = await pi.exec("rex", [
      "run", "-s", session, "-c", ctx.cwd, "--focus=false", "--wait", "--json",
      "--label", "pi-plan", "--", "sh", "-c",
      `dir=$1; shift; export PI_PLAN_WORKER=1
       printf 'Pi worker running in %s\\n' "$PWD"
       exec pi "$@" <"$dir/brief" >"$dir/report" 2>"$dir/error"`,
      "pi-plan", dir, ...args,
    ], { signal });
    if (result.killed) {
      // Stopping the waiting CLI does not necessarily stop the Rex terminal.
      const block = result.stdout.trim() && JSON.parse(result.stdout).block_ids?.[0];
      if (block) await pi.exec("rex", ["block", "close", "-s", session, block]);
      throw new Error("Worker interrupted; check Rex and the checkout before retrying.");
    }
    if (result.code !== 0) {
      const error = join(dir, "error");
      const message = lstatSync(error, { throwIfNoEntry: false }) ? readFileSync(error, "utf8") : result.stderr;
      throw new Error(`Worker exited ${result.code}: ${message.trim().slice(-1000)}`);
    }
    const report = readFileSync(join(dir, "report"), "utf8").trim();
    if (!report) throw new Error("Worker returned no report. Verify the checkout before retrying.");
    const text = report.length > 3000 ? `${report.slice(0, 3000)}\n[Truncated; full report in tool details]` : report;
    return { content: [{ type: "text" as const, text }], details: { report } };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function registerDelegate(pi: ExtensionAPI, session: string | undefined, mode: () => "draft" | "run" | undefined) {
  const workers = new Set<string[]>();

  pi.registerTool({
    name: "delegate", label: "Delegate", defaultActive: false, exposure: "model-only",
    description: "Run one scoped assignment in a fresh Pi in Rex. Wait for a report (3000 characters) before handing off dependent work. Read-only workers have file search and read, no shell.",
    parameters: assignment,
    async execute(_id, task, signal, _update, ctx) {
      const active = mode();
      if (!session || !active) throw new Error("Delegation requires an active plan or goal in Rex.");
      if (active === "draft" && task.edits.length) throw new Error("Draft workers must be read-only (edits: []).");
      signal?.throwIfAborted();
      if (workers.size >= 2) throw new Error("Two workers are already running.");
      const planDir = join(ctx.cwd, ".plan");
      const files = task.edits.map(path => resolve(ctx.cwd, path));
      for (const path of files) {
        if (!path.startsWith(`${ctx.cwd}/`) || path === planDir || path.startsWith(`${planDir}/`)) {
          throw new Error(`Invalid worker file: ${path}`);
        }
        if ([...workers].some(active => active.includes(path))) throw new Error(`Already assigned: ${path}`);
      }
      workers.add(files);
      try {
        return await worker(pi, ctx, session, task, signal);
      } finally {
        workers.delete(files);
      }
    },
  });
}
