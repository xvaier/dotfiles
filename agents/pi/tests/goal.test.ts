import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../extensions/goal.ts";

const target = "Finish the CSV exporter and pass the acceptance suite";
const keepGoing = '{"decision":"continue","reason":"Implement quoted cells next."}';
const done = '{"decision":"done","reason":"The CSV acceptance suite passed."}';
const progress = { role: "assistant", content: [{ type: "text", text: "CSV export works for unquoted cells." }] };

function setup(answer: string | ((signal: AbortSignal) => Promise<string>)) {
  const events: Record<string, Function> = {};
  const requests: { systemPrompt: string; messages: { content: string }[] }[] = [];
  const notices: string[] = [];
  const sent: { content: string }[] = [];
  const commands: Record<string, Function> = {};
  let pending = false;
  extension({
    on(name: string, handler: Function) { events[name] = handler; },
    registerCommand(name: string, definition: { handler: Function }) {
      commands[name] = definition.handler;
    },
    sendMessage(message: { content: string }, options: { triggerTurn: boolean }) {
      assert.equal(options.triggerTurn, true);
      sent.push(message);
    },
    appendUsage() {}, registerTool() {}, getActiveTools: () => ["read"], setActiveTools() {},
  } as any);
  const ctx = {
    cwd: "", isIdle: () => true,
    hasPendingMessages: () => pending,
    ui: { setStatus() {}, notify: (text: string) => notices.push(text) },
    model: { provider: "example", id: "example" },
    modelRegistry: {
      streamSimple(_model: unknown, request: (typeof requests)[number], options: { signal: AbortSignal }) {
        assert.equal("tools" in request, false);
        requests.push(request);
        return { result: async () => ({
          stopReason: "stop",
          content: [{ type: "text", text: typeof answer === "string" ? answer : await answer(options.signal) }],
        }) };
      },
    },
  };
  return {
    command: (text: string) => commands.goal(text, ctx), requests, notices, sent,
    runPlan: (cwd: string) => { ctx.cwd = cwd; return commands.plan("run", ctx); },
    pending: (value: boolean) => { pending = value; },
    review: (options: { outcome?: string; continuation?: boolean; messages?: unknown[] } = {}) => events.agent_before_settle({
      outcome: options.outcome ?? "completed", entries: [{ type: "custom", customType: "prior" }],
      continue: options.continuation ?? false,
      context: { canContinue: false, contextMessages: options.messages ?? [progress] },
    }, ctx),
    abort: () => events.agent_settled({ aborted: true }, ctx),
    navigate: () => events.session_tree({}, ctx),
  };
}

test("an opt-in goal reviews progress and adds a user-role continuation after a normal final answer", async () => {
  const g = setup(keepGoing);
  assert.equal(await g.review(), undefined);
  assert.equal(g.requests.length, 0);
  await g.command(target);
  assert.match(g.sent[0].content, /Finish the CSV exporter/);
  const result = await g.review({ messages: [
    { role: "toolResult", toolName: "bash", isError: true, content: [{ type: "text", text: "x".repeat(15_000) + "quoted cells test failed" }] },
    progress,
  ] });
  const payload = g.requests[0].messages[0].content;
  assert.match(payload, /quoted cells test failed/);
  assert.match(payload, /bash error/);
  assert.ok(payload.length < 3_000);
  assert.equal(result.continue, true);
  assert.equal(result.entries[0].customType, "prior");
  assert.equal(result.entries[1].type, "custom_message");
  assert.match(result.entries[1].content, /Implement quoted cells next/);
});

test("completion disarms the goal; a blocker pauses until explicit resume", async () => {
  const complete = setup(done);
  await complete.command(target);
  assert.equal(await complete.review(), undefined);
  assert.match(complete.notices.at(-1)!, /done.*suite passed/);
  await complete.review();
  assert.equal(complete.requests.length, 1);

  const blocked = setup('{"decision":"blocked","reason":"The user must approve access to the fixture."}');
  await blocked.command(target);
  await blocked.review();
  await blocked.review();
  assert.equal(blocked.requests.length, 1);
  assert.match(blocked.notices.at(-1)!, /paused.*approve access/);
  await blocked.command("resume");
  assert.equal(blocked.sent.length, 2);
  await blocked.review();
  assert.equal(blocked.requests.length, 2);
});

test("five continuations exhaust a goal's budget without affecting normal work", async () => {
  const g = setup(keepGoing);
  await g.command(target);
  for (let i = 0; i < 5; i++) assert.equal((await g.review()).continue, true);
  assert.equal(await g.review(), undefined);
  assert.match(g.notices.at(-1)!, /limit reached/);
  await g.review();
  assert.equal(g.requests.length, 6);
});

test("queued work takes priority and failed runs, invalid verdicts, Escape and tree navigation do not restart work", async () => {
  const g = setup("not a verdict");
  await g.command(target);
  g.pending(true);
  assert.equal(await g.review(), undefined);
  g.pending(false);
  assert.equal(await g.review({ continuation: true }), undefined);
  assert.equal(await g.review({ outcome: "error" }), undefined);
  assert.equal(g.requests.length, 0);
  await g.command("resume");
  assert.equal(await g.review(), undefined);
  assert.match(g.notices.at(-1)!, /review failed/);
  await g.command("resume");
  g.abort();
  assert.equal(await g.review(), undefined);
  assert.match(g.notices.at(-1)!, /Interrupted/);
  await g.command("resume");
  g.navigate();
  assert.equal(await g.review(), undefined);
  assert.equal(g.requests.length, 1);
});

test("plan reviews read current evidence, renew the budget once per gate and reject premature completion", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "goal-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, ".plan"));
  const file = join(cwd, ".plan/plan.md");
  const draft = "# Export CSV\n## Gate 1: Parser\n- [ ] Parser\nEvidence:\n## Gate 2: CLI\n- [ ] CLI\nEvidence:";
  writeFileSync(file, draft);
  let count = 0;
  const g = setup(async () => JSON.stringify({ ...JSON.parse(done), verifiedGates: count }));
  await g.runPlan(cwd);
  for (let i = 0; i < 5; i++) assert.equal((await g.review()).continue, true);
  const partial = draft.replace("[ ]", "[x]").replace("Evidence:", "Evidence: parser tests passed");
  writeFileSync(file, partial);
  count = 1;
  await g.command("status");
  assert.match(g.notices.at(-1)!, /Export CSV.*1\/2.*CLI/);
  for (let i = 0; i < 5; i++) assert.equal((await g.review()).continue, true);
  assert.equal(JSON.parse(g.requests.at(-1)!.messages[0].content).plan, partial);
  count = 2;
  assert.equal(await g.review(), undefined);
  assert.match(g.notices.at(-1)!, /limit reached/);
  await g.command("resume");
  writeFileSync(file, partial.replace("[ ]", "[x]") + " CLI tests passed");
  assert.equal(await g.review(), undefined);
  assert.match(g.notices.at(-1)!, /review: done/);
});

test("a changed gate requires explicit plan approval, not goal resume", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "goal-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, ".plan"));
  const file = join(cwd, ".plan/plan.md");
  writeFileSync(file, "## Gate 1: Parser");
  const g = setup(keepGoing);
  await g.runPlan(cwd);
  writeFileSync(file, "## Gate 1: CLI");
  await g.review();
  assert.equal(g.requests.length, 0);
  await g.command("resume");
  assert.match(g.notices.at(-1)!, /plan run/);
  assert.equal(g.sent.length, 1);
  await g.runPlan(cwd);
  assert.equal(g.sent.length, 2);
});

test("stopping during a model review aborts it and discards the verdict", async () => {
  let resolve!: (text: string) => void;
  let signal: AbortSignal | undefined;
  const g = setup((requestSignal) => {
    signal = requestSignal;
    return new Promise((finish) => { resolve = finish; });
  });
  await g.command(target);
  const result = g.review();
  await g.command("stop");
  assert.equal(signal?.aborted, true);
  resolve(keepGoing);
  assert.equal(await result, undefined);
  assert.match(g.notices.at(-1)!, /Goal mode off/);
});
