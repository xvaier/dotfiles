import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { getKeybindings, visibleWidth } from "@earendil-works/pi-tui";
import goal from "../extensions/goal.ts";
import { board, strip } from "../extensions/goal/board.ts";
import { trackCosts } from "../extensions/goal/costs.ts";
import { rexStatus } from "../extensions/goal/rex.ts";
import type { ProgramStatus, Terminal } from "@earendil-works/pi-tui";
import { git, journal, load, privateProject, read, save, state, type Attempt } from "../extensions/goal/project.ts";
import { snapshot, snapshotHere, worktree } from "../extensions/goal/workers.ts";

const milestone = "milestones/export.md";
const plan = `# Export
- [ ] A1 Quote newlines
  Files: csv.ts
  Check: Round trip
  Related: B1
- [ ] A2 Test input
  Needs: A1
  Check: Empty file
- [ ] B1 Document CSV
  Blocked: Choose filename
  Check: Readme example
`;
function fixture(t: TestContext, baseline = true) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "implan-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "csv.ts"), "original");
  if (baseline) {
    git(cwd, "add", "csv.ts");
    git(cwd, "-c", "user.name=Example", "-c", "user.email=example@example.org", "-c", "core.hooksPath=/dev/null", "commit", "--no-gpg-sign", "-qm", "fixture");
  }
  privateProject(cwd, true);
  save(cwd, "overview.md", "# Atlas 世界\n[Export](milestones/export.md)", read(cwd, "overview.md"));
  save(cwd, milestone, plan, undefined);
  return { cwd, root };
}

test("only reviewed tasks count; dependencies block but related tasks and inbox do not", t => {
  const { cwd } = fixture(t);
  save(cwd, "other.md", "- [ ] Later", read(cwd, "other.md"));
  const original = load(cwd, []);
  const [task] = original.tasks;
  assert.equal(original.inbox, 1);
  assert.equal(original.tasks.length, 3);
  assert.equal(state(task, original, []), "○ ready");
  save(cwd, milestone, plan.replace("[ ]", "[x]"), plan);
  const p = load(cwd, []);
  assert.equal(state(p.tasks[0], p, []), "! unverified");
  assert.equal(state(p.tasks[1], p, []), "← A1");
  const runs = [{ task: "A1", role: "review", result: "accepted", candidate: "abc", report: "PASS\nchecked", spec: task.spec }] as Attempt[];
  const accepted = load(cwd, runs);
  assert.equal(state(accepted.tasks[1], accepted, runs), "○ ready");
  const theme = { fg: (_: string, s: string) => s } as any;
  for (const width of [12, 32, 52, 100]) {
    const lines = strip({ project: accepted, mode: "running", runs }, theme, width);
    assert.ok(lines.every(line => visibleWidth(line) <= width));
    assert.match(lines[0], /▸ \/plan/);
    if (width >= 52) assert.match(lines[1], /1\/3.*Export 1\/3/);
  }
  save(cwd, milestone, read(cwd, milestone)!.replace("Round trip", "Harder check"), read(cwd, milestone));
  assert.equal(load(cwd, runs).tasks[0].accepted, false);
});

test("Rex keeps working across PM turn boundaries without hiding dialogs or leaking worker records", t => {
  const { cwd } = fixture(t);
  const project = load(cwd, []);
  const workers = [
    { id: "W1", task: "A1", role: "implement", result: "running" },
    { id: "W2", task: "B1", role: "review", result: "running" },
  ] as Attempt[];
  const root: ProgramStatus[] = [], writes: string[] = [];
  const original = (s: ProgramStatus) => root.push(s);
  const terminal = { setProgramStatus: original, write: (s: string) => writes.push(s) } as unknown as Terminal;
  const rex = rexStatus(terminal);
  const view = { project, runs: workers, mode: "running" };
  rex.update(view, workers, false);
  terminal.setProgramStatus({ state: "done" });
  rex.update(view, workers, false);
  assert.equal(root.length, 1);
  assert.equal(root[0].state, "working");
  assert.match(root[0].message!, /2 workers · 0\/3 accepted/);
  assert.match(writes[0], /progress=0:state=working/);
  const children = () => writes.filter(s => s.includes("id=implan"));
  assert.equal(children().length, 2);
  assert.match(children()[0], /7501;id=implan\/W1:title=.*:state=working/);
  assert.equal(Buffer.from(children()[0].match(/title=([^:]+)/)![1], "base64").toString(), "W1 · A1 · Implementing");
  assert.doesNotMatch(children()[0], /progress=/);
  project.tasks[0].accepted = true;
  for (const kind of ["auth", "permission", "question"] as const) {
    terminal.setProgramStatus({ state: "blocked", kind });
    rex.update(view, workers.slice(1), false);
    assert.deepEqual(root.at(-1), { state: "blocked", kind });
    assert.ok(writes.some(line => line.includes(`progress=33:state=blocked:kind=${kind}`)));
    terminal.setProgramStatus({ state: "done" });
    assert.equal(root.at(-1)?.message, "B1 · Reviewing");
  }
  assert.match(children()[2], /id=implan\/W1:state=clear/);
  rex.dispose();
  assert.match(children()[3], /id=implan\/W2:state=clear/);
  assert.equal(terminal.setProgramStatus, original);
});

test("Rex distinguishes approval, decisions, pause, failure and accepted work", t => {
  const { cwd } = fixture(t);
  const project = load(cwd, []);
  let status: ProgramStatus = { state: "idle" };
  const terminal = { setProgramStatus(s: ProgramStatus) { status = s; }, write() {} } as unknown as Terminal;
  const rex = rexStatus(terminal);
  const view = { project, runs: [] as Attempt[], mode: "paused" };
  const current = (paused = false) => {
    rex.update(view, [], paused);
    return status;
  };
  assert.equal(current().kind, "question");
  project.tasks[2].blocked = "";
  assert.equal(current().kind, "permission");
  assert.equal(current(true).state, "idle");
  view.runs.push({ result: "failed", task: "A1", role: "fix", report: "failure" } as Attempt);
  assert.equal(current().state, "error");
  assert.equal(current().message, "A1 · fix failed");
  view.runs[0].interrupted = true;
  assert.equal(current().state, "idle");
  view.mode = "running";
  terminal.setProgramStatus({ state: "working" });
  for (const task of project.tasks) task.accepted = true;
  assert.equal(current().state, "working");
  terminal.setProgramStatus({ state: "done" });
  assert.equal(current().state, "done");
  assert.equal(current().message, "3/3 accepted");
  rex.dispose();
});

test("the project widget expands inline, respects editor input and releases navigation on collapse", t => {
  const { cwd } = fixture(t);
  const project = load(cwd, []);
  let input: ((key: string) => unknown) | undefined;
  let editor = "", overlay = false;
  const ui = {
    getEditorText: () => editor,
    onTerminalInput(fn: typeof input) { input = fn; return () => { input = undefined; }; },
  };
  const tui = { terminal: { rows: 30 }, requestRender() {}, hasOverlay: () => overlay };
  const plain = (_: string, s: string) => s;
  const panel = board({ ui } as any, tui as any, { fg: plain, bg: plain } as any,
    () => ({ project, runs: [], mode: "paused" }));
  const frame = () => panel.render(80).join("\n");
  const collapsed = frame();
  assert.doesNotMatch(collapsed, /Quote newlines/);
  panel.toggle();
  assert.equal(frame().match(/Atlas/g)?.length, 1);
  assert.equal(frame().match(/Export/g)?.length, 1);
  assert.match(frame(), /› A1  Quote newlines/);
  editor = "/plan";
  assert.equal(input?.("\r"), undefined);
  editor = ""; overlay = true;
  assert.equal(input?.("\x1b"), undefined);
  overlay = false;
  assert.deepEqual(input?.("\x1b[B"), { consume: true });
  assert.match(frame(), /› A2  Test input/);
  input?.("\r");
  assert.match(frame(), /Check +Empty file/);
  tui.terminal.rows = 12;
  const small = panel.render(32);
  assert.ok(small.length <= 7 && small.every(line => visibleWidth(line) <= 32));
  input?.("\x1b");
  assert.match(frame(), /› A2/);
  input?.("\x1b");
  assert.equal(frame(), collapsed);
  assert.equal(input, undefined);
  panel.toggle(); panel.toggle();
  assert.equal(frame(), collapsed);
  panel.toggle(); panel.dispose();
  assert.equal(input, undefined);
});

test("handoffs show newest first, open one formatted report and return to the same row", t => {
  initTheme("dark", false);
  const { cwd } = fixture(t);
  const project = load(cwd, []);
  const runs = [
    { id: "W1", role: "implement", result: "returned", report: "Older evidence" },
    { id: "W2", role: "review", result: "changes", report: "### Findings\n\n**Missing newline**\n\n- First\n- Second" },
    { id: "W3", role: "fix", result: "running", report: "", pid: 123 },
  ].map(a => ({ ...a, task: "A1", start: Date.now(), inPlace: true })) as Attempt[];
  let key!: (data: string) => void;
  const ui = { getEditorText: () => "", onTerminalInput(fn: typeof key) { key = fn; return () => {}; } };
  const tui = { terminal: { rows: 36 }, requestRender() {}, hasOverlay: () => false };
  const plain = (_: string, s: string) => s;
  const panel = board({ ui } as any, tui as any, { fg: plain, bg: plain } as any, () => ({ project, runs, mode: "in-place" }));
  const frame = (width = 80) => {
    const lines = panel.render(width);
    assert.ok(lines.every(s => visibleWidth(s) <= width));
    return lines.join("\n");
  };
  panel.toggle(); key("\r");
  assert.match(frame(), /W3.*running.*W2.*changes requested.*W1/s);
  assert.equal(frame().match(/Quote newlines/g)?.length, 1);
  assert.doesNotMatch(frame(), /Missing newline|Older evidence|PID/);
  key("\x1b[B");
  assert.match(frame(), /› .*W2/);
  key("\r");
  assert.match(frame(), /Findings[\s\S]*Missing newline/);
  assert.doesNotMatch(frame(), /\*\*|Older evidence|W3/);
  assert.match(frame(), /First.*\n.*Second/);
  frame(26);
  key("\x1b"); assert.match(frame(), /› .*W2/);
  key("\x1b[B"); frame(); key("\r");
  assert.match(frame(), /Older evidence/);
  panel.dispose();
});

test("invalid graphs, stale writes, tracked files and path escapes fail closed", t => {
  const { cwd } = fixture(t);
  assert.equal(git(cwd, "status", "--short"), "");
  assert.throws(() => save(cwd, milestone, "lost", "stale"), /changed/);
  for (const [change, error] of [["Needs: A2", /Cycle: A1 → A2 → A1/], ["Related: X", /unknown task/], ["Files: ../x", /duplicate Files/]] as const) {
    save(cwd, milestone, plan.replace("Related: B1", change), read(cwd, milestone));
    assert.throws(() => load(cwd, []), error);
  }
  assert.throws(() => read(cwd, "../csv.ts"));
  symlinkSync(join(cwd, "csv.ts"), join(cwd, ".implan/other/link.md"));
  assert.throws(() => read(cwd, "other/link.md"), /Unsafe/);
  git(cwd, "add", "-f", ".implan/overview.md");
  assert.throws(() => privateProject(cwd), /tracked/);
});

function harness(cwd: string, inspect?: (panel: any) => void) {
  const hooks: Record<string, Function> = {};
  const messages: string[] = [], notices: string[] = [];
  let tools = ["read", "edit", "bash"], confirm = true;
  const ctx = { cwd, mode: "tui", isIdle: () => true,
    sessionManager: { getEntries: () => [], getLeafId: () => null, getSessionId: () => "test-session", getBranch: () => [{ type: "custom", customType: "implan-mode", data: true }] }, ui: {
    setStatus() {}, setWidget() {}, notify(s: string) { notices.push(s); },
    async custom(factory: Function, options: any) {
      assert.equal(options.overlay, undefined);
      assert.equal(options.blocked.kind, "permission");
      let answer: string | undefined;
      const plain = (_: string, s: string) => s;
      const panel = factory({ terminal: { rows: 30 }, requestRender() {} }, { fg: plain, bg: plain, bold: String },
        getKeybindings(), (value: string) => answer = value);
      inspect?.(panel);
      if (confirm) panel.handleInput("\x1b[C");
      panel.handleInput("\r");
      panel.dispose();
      assert.ok(answer);
      return answer;
    },
  } };
  goal({ registerCommand(name: string, def: any) { hooks[name] = def.handler; }, registerTool(def: any) { hooks[def.name] = def.execute; },
    on(name: string, fn: Function) { hooks[name] = fn; }, getActiveTools: () => tools, setActiveTools(names: string[]) { tools = names; },
    sendMessage(msg: any) { messages.push(msg.content); }, appendEntry() {}, sendUserMessage(text: string) { messages.push(text); } } as any);
  const tool = async (args: object) => (await hooks.implan("id", args, undefined, undefined, ctx)).content[0].text;
  return { tools: () => tools, notices, messages, confirm: (yes: boolean) => confirm = yes, command: (s: string) => hooks.plan(s, ctx),
    call: (toolName: string) => hooks.tool_call({ toolName }, ctx), tool,
    shutdown: (reason: string) => hooks.session_shutdown({ reason }, ctx),
    restore: (reason = "reload") => hooks.session_start({ reason }, ctx),
    dispatch: (role: string, task = "A1") => tool({ action: "dispatch", task, role, text: "Check CSV" }) };
}

function report(text: string, total = 0.25) {
  return `printf '%s\\n' '${JSON.stringify({ type: "message_end", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text }], usage: { cost: { total } } } })}'`;
}

test("restoration defaults to inspect and requires separate in-place reapproval", async t => {
  const { cwd } = fixture(t, false);
  const task = load(cwd, []).tasks[0];
  const job = { id: "W1", task: task.id, spec: task.spec, ticket: task.ticket, role: "fix", inPlace: true, pid: 123, result: "failed", interrupted: true, report: "Interrupted" };
  save(cwd, journal, JSON.stringify([job]), undefined);
  const frames: string[] = [];
  const pm = harness(cwd, panel => frames.push(panel.render(86).join("\n")));
  pm.confirm(false);
  await pm.restore("startup");
  assert.match(frames[0], /Restored project.*0\/3.*Interrupted +A1.*0 active.*\[ Inspect \].*Resume in-place.*Leave paused/s);
  assert.match(frames[0], /partial/);
  await assert.rejects(pm.dispatch("fix"), /Requires/);
  await pm.shutdown("quit");
  const next = harness(cwd, panel => frames.push(panel.render(86).join("\n")));
  await next.restore("resume");
  assert.equal(frames.length, 3);
  assert.match(frames[2], /Approve execution.*in-place/s);
  assert.equal(next.messages.length, 1);
  await next.command("off");
  save(cwd, journal, JSON.stringify([{ ...job, result: "running" }]), read(cwd, journal));
  const held = harness(cwd, panel => frames.push(panel.render(86).join("\n")));
  await held.restore("startup");
  assert.match(frames.at(-1)!, /1 unverified.*W1.*\/plan recover/s);
  assert.doesNotMatch(frames.at(-1)!, /Resume in-place|Resume execution/);
  assert.equal(held.messages.length, 0);
  await held.command("off");
});

test("project costs count only PM intervals once across sessions, including compaction and failed workers", t => {
  const { cwd } = fixture(t);
  const mode = (data: boolean) => ({ type: "custom", customType: "implan-mode", data });
  const entry = (id: string, total: number) => ({ type: "message", id, message: { role: "assistant", usage: { cost: { total } } } });
  const entries = [entry("chat", 9), mode(true), entry("a", 1), mode(false), entry("unrelated", 8)];
  const ctx = { cwd, sessionManager: { getEntries: () => entries, getLeafId: () => "leaf" } } as any;
  const first = trackCosts(ctx, false);
  assert.equal(first([]).pm, 1);
  assert.equal(first([]).pm, 1);
  const next = [mode(true), entry("a", 1), entry("b", 2), { type: "compaction", id: "c", usage: { cost: { total: 0.5 } } }];
  ctx.sessionManager.getEntries = () => next;
  const costs = trackCosts(ctx, true);
  const runs = [{ cost: 0.25, result: "failed", pid: 1 }, { result: "returned", pid: 2 }] as Attempt[];
  const cost = costs(runs);
  assert.deepEqual(cost, { pm: 3.5, workers: 0.25, partial: true });
  const theme = { fg: (_: string, s: string) => s } as any;
  const view = { project: load(cwd, runs), runs, mode: "paused", cost };
  assert.match(strip(view, theme, 100, "help").join("\n"), /Project ~\$3.75 partial.*PM \$3.50.*Workers \$0.25/);
});

test("approval keeps risk and actions visible while reviewing the whole plan without repeating shared files", async t => {
  const { cwd } = fixture(t);
  const tasks = Array.from({ length: 11 }, (_, i) => `- [ ] A${i + 1} Task ${i + 1}\n  Files: drafts/${i}/note.md, drafts/${i}/draft.blend, shared.md\n  Check: Inspect output`);
  save(cwd, milestone, `# Export\n${tasks.join("\n")}`, plan);
  let inspected = false;
  const pm = harness(cwd, panel => {
    const frame = (width = 100) => {
      const lines: string[] = panel.render(width);
      assert.ok(lines.every(line => visibleWidth(line) <= width));
      return lines.join("\n");
    };
    assert.match(frame(), /Tasks \(11\).*Files \(23\)/);
    assert.match(frame(), /\[ Cancel \].*Run in-place/);
    assert.doesNotMatch(frame(), /draft\.blend/);
    panel.handleInput("\x1b[C");
    panel.handleInput("\t");
    assert.match(frame(), /A11  Task 11/);
    assert.match(frame(), /\[ Cancel \]/);
    panel.handleInput("\t");
    assert.equal(frame().match(/shared\.md/g)?.length, 1);
    assert.match(frame(), /drafts\/0\//);
    for (let i = 0; i < 50; i++) panel.handleInput("\x1b[B");
    assert.match(frame(), /drafts\/10\//);
    assert.match(frame(), /No rollback/);
    assert.match(frame(32), /Run in-place/);
    inspected = true;
  });
  pm.confirm(false);
  await pm.command("run here");
  assert.ok(inspected, pm.notices.join("\n"));
  assert.equal(pm.messages.length, 0);
  await pm.command("off");
});

test("PM stays restricted on pause, requires approval, rejects overlap with a second PM and holds unknown attempts", async t => {
  const { cwd } = fixture(t);
  save(cwd, journal, JSON.stringify([{ id: "W1", task: "A1", role: "implement", start: Date.now(), report: "", result: "running" }]), undefined);
  const pm = harness(cwd);
  await pm.command("init");
  const other = harness(cwd);
  await other.command("run");
  assert.match(other.notices[0], /Another PM/);
  await assert.rejects(pm.dispatch("implement"), /recovery/);
  await pm.command("recover");
  pm.confirm(false);
  await pm.command("run");
  await assert.rejects(pm.dispatch("implement"), /Requires/);
  pm.confirm(true);
  await pm.command("run");
  await assert.rejects(pm.dispatch("implement", "A2"), /not ready/);
  await assert.rejects(pm.dispatch("test", "B1"), /not ready/);
  await assert.rejects(pm.tool({ action: "accept", task: "A1" }), /fresh/);
  const answer = { action: "resolve", task: "B1", text: "Use export.csv" };
  pm.confirm(false);
  await pm.tool(answer);
  assert.equal(read(cwd, milestone), plan);
  pm.confirm(true);
  assert.match(await pm.tool(answer), /running.*\nB1.*○ ready.*export.csv/s);
  assert.match(read(cwd, milestone)!, /Decision: Use export.csv/);
  save(cwd, milestone, plan.replace("Round trip", "Changed"), read(cwd, milestone));
  await assert.rejects(pm.dispatch("implement"), /Requires/);
  await pm.command("pause");
  for (const name of ["write", "edit", "bash", "delegate", "codemode"]) assert.ok(pm.call(name).block);
  assert.equal(pm.call("ask_user"), undefined);
  await pm.command("off");
  assert.deepEqual(pm.tools(), ["read", "edit", "bash"]);
});

async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await wait(25);
  }
  assert.fail("Timed out waiting for worker");
}

for (const during of [true, false]) {
  test(`a worker completing ${during ? "during" : "after"} reload reports once to the new PM`, async t => {
    const { cwd, root } = fixture(t, false);
    const old = process.env.PATH;
    t.after(() => { process.env.PATH = old; });
    process.env.PATH = `${root}${delimiter}${old}`;
    writeFileSync(join(root, "pi"), `#!/bin/sh
read -r line
while [ ! -f release ]; do sleep 0.04; done
printf 'fixed' > csv.ts
${report("implementation complete")}\n`, { mode: 0o700 });
    const original = harness(cwd);
    await original.command("run here");
    await original.dispatch("implement");
    const pid = JSON.parse(read(cwd, journal)!)[0].pid;
    await original.shutdown("reload");
    const next = harness(cwd);
    if (!during) {
      await next.restore();
      assert.match(next.notices.join(" "), /Reconnected.*W1/);
      await assert.rejects(next.dispatch("implement"), /one worker/);
    }
    writeFileSync(join(cwd, "release"), "");
    if (during) {
      await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
      await wait(100);
      await next.restore();
    }
    await until(() => next.messages.length > 0);
    assert.equal(original.messages.length, 1);
    assert.equal(next.messages.length, 1);
    assert.match(next.messages[0], /implementation complete/);
    assert.match(await next.tool({ action: "status" }), /^in-place/);
    assert.equal(next.call("bash").block, true);
    const attempts = JSON.parse(read(cwd, journal)!);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].pid, pid);
    assert.equal(attempts[0].result, "returned");
    await next.command("off");
  });
}

test("an interrupted fix can retry the prior rejection, but cannot skip re-review", async t => {
  const { cwd, root } = fixture(t, false);
  const old = process.env.PATH;
  t.after(() => { process.env.PATH = old; });
  process.env.PATH = `${root}${delimiter}${old}`;
  writeFileSync(join(root, "pi"), `#!/bin/sh
read -r line
if ! test -f release; then exec sleep 30; fi
grep -q 'missing newline' || exit 1
printf 'fixed' > csv.ts
${report("fixed")}\n`, { mode: 0o700 });
  const task = load(cwd, []).tasks[0];
  const base = { task: task.id, spec: task.spec, ticket: task.ticket, inPlace: true, branch: "", start: Date.now() };
  const runs: Attempt[] = [
    { ...base, id: "W1", role: "review", result: "changes", report: "CHANGES\nmissing newline" },
    { ...base, id: "W2", role: "fix", result: "failed", report: "Error: Interrupted; inspect partial edits" },
  ];
  save(cwd, journal, JSON.stringify(runs), undefined);
  const lines = strip({ project: load(cwd, runs), mode: "paused", runs }, { fg: (_: string, s: string) => s } as any, 100);
  assert.match(lines.join("\n"), /W2 · A1 fix interrupted.*\/plan run here/);
  const pm = harness(cwd);
  await pm.command("run here");
  await pm.dispatch("fix");
  await pm.shutdown("reload");
  const restored = harness(cwd);
  await restored.restore();
  await restored.command("pause");
  await until(() => restored.notices.some(s => s.includes("fix interrupted")));
  await assert.rejects(restored.dispatch("fix"), /Requires/);
  writeFileSync(join(cwd, "release"), "");
  await restored.command("run here");
  await restored.dispatch("fix");
  await until(() => restored.messages.some(s => s.includes("fix returned")));
  await assert.rejects(restored.dispatch("fix"), /rejected review/);
  await assert.rejects(restored.tool({ action: "accept", task: "A1" }), /fresh passing review/);
  await restored.command("off");
});

test("two scouts can run without blocking chat; pause stops them without waking the PM", async t => {
  const { cwd, root } = fixture(t);
  const old = process.env.PATH;
  t.after(() => { process.env.PATH = old; });
  process.env.PATH = `${root}${delimiter}${old}`;
  writeFileSync(join(root, "pi"), `#!/bin/sh
case "$*" in *bash*|*edit*) exit 1;; esac
exec sleep 30\n`, { mode: 0o700 });
  const pm = harness(cwd);
  await pm.command("init");
  await pm.dispatch("explore");
  await assert.rejects(pm.dispatch("explore", "A2"), /already assigned/);
  await pm.dispatch("explore", "B1");
  await assert.rejects(pm.dispatch("explore", ""), /Two workers/);
  assert.match(await pm.tool({ action: "status" }), /◉ explore/);
  await pm.command("pause");
  await pm.command("off");
  const runs = JSON.parse(read(cwd, journal)!);
  assert.equal(runs.length, 2);
  assert.ok(runs.every((a: Attempt) => a.result === "failed" && a.end));
  assert.deepEqual(pm.messages, []);
});

test("unborn HEAD stops before Worktrunk; explicit in-place approval supports untracked assets and a failed prelaunch receipt", async t => {
  const { cwd, root } = fixture(t, false);
  const old = process.env.PATH;
  t.after(() => { process.env.PATH = old; });
  process.env.PATH = `${root}${delimiter}${old}`;
  writeFileSync(join(root, "pi"), `#!/bin/sh
set -eu
read -r line
case "$line" in
  *implement*) sleep 0.3; printf 'fixed' > csv.ts; ${report("intermediate", 0.1)}; echo '{"type":"message_update","usage":{"cost":{"total":5}}}'; ${report("implemented")};;
  *review*) grep -q fixed csv.ts; ${report("PASS\nround trip passed")};;
  *) exit 1;;
esac\n`, { mode: 0o700 });
  save(cwd, journal, JSON.stringify([{ id: "W1", role: "implement", task: "A1", ticket: "A1", branch: "implan-123456789abc", result: "failed", report: "bad revision" }]), undefined);
  const pm = harness(cwd);
  await pm.command("run");
  assert.match(pm.notices.at(-1)!, /No Git commits.*run here/);
  assert.equal(pm.messages.length, 0);
  pm.confirm(false);
  await pm.command("run here");
  await assert.rejects(pm.dispatch("implement"), /Requires/);
  pm.confirm(true);
  await pm.command("run here");
  assert.equal(pm.call("bash").block, true);
  assert.match(await pm.dispatch("implement"), /started.*in-place/);
  await assert.rejects(pm.dispatch("explore", "B1"), /one worker/);
  async function finished() {
    for (let i = 0; i < 100; i++) {
      const job = JSON.parse(read(cwd, journal)!).at(-1);
      if (job.result !== "running") return job.result;
      await wait(25);
    }
    assert.fail("worker did not finish");
  }
  assert.equal(await finished(), "returned");
  assert.equal(readFileSync(join(cwd, "csv.ts"), "utf8"), "fixed");
  await pm.dispatch("review");
  assert.equal(await finished(), "passed");
  assert.match(await pm.tool({ action: "status" }), /workers \$0.60/);
  writeFileSync(join(cwd, "csv.ts"), "drift");
  await assert.rejects(pm.tool({ action: "accept", task: "A1" }), /Candidate changed/);
  writeFileSync(join(cwd, "csv.ts"), "fixed");
  assert.match(await pm.tool({ action: "accept", task: "A1" }), /Accepted A1 in-place/);
  assert.equal(git(cwd, "ls-files"), "");
  assert.equal(git(cwd, "worktree", "list").split("\n").length, 1);
  await pm.command("off");
});

test("in-place checks stream large declared files, skip unrelated assets and reject linked paths before launch", async t => {
  const { cwd, root } = fixture(t, false);
  const file = join(cwd, "asset.blend");
  writeFileSync(file, Buffer.alloc(33_000_000));
  const initial = await snapshotHere(cwd, ["asset.blend"]);
  writeFileSync(join(cwd, "other"), "not assigned");
  assert.equal((await snapshotHere(cwd, ["asset.blend"])).digest, initial.digest);
  writeFileSync(file, "updated");
  assert.notEqual((await snapshotHere(cwd, ["asset.blend"])).digest, initial.digest);
  symlinkSync(root, join(cwd, "linked"));
  save(cwd, milestone, plan.replace("csv.ts", "linked/csv.ts"), plan);
  const pm = harness(cwd);
  await pm.command("run here");
  await assert.rejects(pm.dispatch("implement"), /Linked path/);
  assert.match(pm.notices.at(-1)!, /before launch; no worker started/);
  assert.match(await pm.tool({ action: "status" }), /^paused/);
  await pm.command("off");
});

test("background handoffs use one isolated ticket tree; changed candidates require a fresh review", async t => {
  if (!process.env.PATH?.split(delimiter).some(dir => spawnSync(join(dir, "wt"), ["switch", "-h"], { encoding: "utf8" }).stdout?.includes("--no-hooks"))) return t.skip("Worktrunk not installed");
  const { cwd, root } = fixture(t);
  const old = { ...process.env };
  t.after(() => { process.env.PATH = old.PATH; if (old.WORKTRUNK_CONFIG_PATH) process.env.WORKTRUNK_CONFIG_PATH = old.WORKTRUNK_CONFIG_PATH; else delete process.env.WORKTRUNK_CONFIG_PATH; });
  process.env.WORKTRUNK_CONFIG_PATH = join(root, "config.toml");
  writeFileSync(process.env.WORKTRUNK_CONFIG_PATH, 'worktree-path = "{{ repo_path }}/.worktrees/{{ branch }}"\n');
  process.env.PATH = `${root}${delimiter}${old.PATH}`;
  writeFileSync(join(root, "pi"), `#!/bin/sh
set -eu
test "$PI_PLAN_WORKER" = 1
read -r line
case "$line" in
  *implement*) printf 'broken' > csv.ts; ${report("implemented")};;
  *fix*) printf 'fixed' > csv.ts; ${report("fixed")};;
  *review*) if grep -q broken csv.ts; then ${report("CHANGES\nnewline regression")}; else ${report("PASS\nround trip passed")}; fi;;
  *) ${report("findings")};;
esac\n`, { mode: 0o700 });
  const pm = harness(cwd);
  await pm.command("run");
  async function run(role: string, expected: string) {
    await pm.dispatch(role);
    for (let i = 0; i < 200; i++) {
      const a = JSON.parse(read(cwd, journal)!).at(-1);
      if (a.result !== "running") { assert.equal(a.result, expected, a.report); return a; }
      await wait(25);
    }
    assert.fail("Worker did not finish");
  }
  const job = await run("implement", "returned");
  const dir = await worktree(cwd, job.branch, false);
  assert.equal(readFileSync(join(cwd, "csv.ts"), "utf8"), "original");
  await run("review", "changes");
  await run("fix", "returned");
  await run("review", "passed");
  const before = snapshot(dir).digest;
  writeFileSync(join(dir, "new.ts"), "another change");
  assert.notEqual(snapshot(dir).digest, before);
  await assert.rejects(pm.tool({ action: "accept", task: "A1" }), /changed/);
  rmSync(join(dir, "new.ts"));
  await run("review", "passed");
  await pm.tool({ action: "accept", task: "A1" });
  assert.match(read(cwd, milestone)!, /\[x\] A1/);
  assert.match(await pm.tool({ action: "status" }), /A2 Test input · ○ ready/);
  await pm.command("off");
});
