import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import goal from "../extensions/goal.ts";

function setup(t: TestContext, rex = true) {
  const cwd = mkdtempSync(join(tmpdir(), "pi plan test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, ".plan"));
  const file = join(cwd, ".plan/plan.md");
  const ctx = { cwd, isIdle: () => true, ui: { notify() {}, setStatus() {}, confirm: async () => false } };
  const hooks: Record<string, Function> = {};
  const prompts: string[] = [];
  let tools = ["read", "grep", "bash", "write", "edit"];
  const api = {
    registerCommand: (name: string, command: any) => hooks[name] = command.handler,
    sendMessage: (message: { content: string }) => prompts.push(message.content),
    registerTool: (tool: any) => hooks.delegate = tool.execute,
    on: (name: string, fn: Function) => hooks[name] = fn,
    getActiveTools: () => tools,
    setActiveTools: (names: string[]) => tools = names,
    sendUserMessage: (text: string) => prompts.push(text),
    exec: async (_cmd: string, _args: string[]): Promise<any> => { throw new Error("Unexpected launch"); },
  };
  const session = process.env.REX_SESSION;
  if (rex) process.env.REX_SESSION = "test-session";
  else delete process.env.REX_SESSION;
  try { goal(api as any); } finally {
    if (session === undefined) delete process.env.REX_SESSION;
    else process.env.REX_SESSION = session;
  }
  const delegate = (edits: string[] = [], objective = "Review $(touch unexpected)") => hooks.delegate("id", {
    objective, context: "parser.ts", edits, verify: "Check empty input",
  }, undefined, undefined, ctx);
  return { api, ctx, file, prompts, delegate, command: (text: string) => hooks.plan(text, ctx),
    startGoal: (text: string) => hooks.goal(text, ctx),
    settle: () => hooks.agent_settled({ aborted: true }, ctx), call: (toolName: string, path = "") => hooks.tool_call({ toolName, input: { path } }, ctx) };
}

test("draft restricts writes, then releases restrictions and protects existing progress", async t => {
  const p = setup(t);
  await p.command("Fix parser");
  assert.match(p.prompts[0], /Fix parser/);
  assert.match(p.prompts[0], /Start with a read-only delegate call/);
  assert.ok(p.api.getActiveTools().includes("delegate"));
  assert.equal(p.call("write", p.file), undefined);
  assert.equal(p.call("edit", "parser.ts").block, true);
  assert.equal(p.call("bash").block, true);
  assert.equal(p.call("delegate"), undefined);
  await assert.rejects(p.delegate(["parser.ts"]), /must be read-only/);
  p.api.exec = async () => ({ code: 1, stderr: "scout launch attempted" });
  await assert.rejects(p.delegate(), /scout launch attempted/);
  p.settle();
  assert.ok(!p.api.getActiveTools().includes("delegate"));
  await assert.rejects(p.delegate(), /requires/);
  assert.equal(p.call("edit", "parser.ts"), undefined);
  writeFileSync(p.file, "unfinished");
  await p.command("replace");
  assert.equal(p.prompts.length, 1);
});

test("resume needs a nonempty plan; workers share neither history nor shell input", async t => {
  const p = setup(t);
  await p.command("run");
  assert.equal(p.prompts.length, 0);
  writeFileSync(p.file, "## Gate 1\n- [ ] private context");
  await p.command("run");
  assert.ok(p.api.getActiveTools().includes("delegate"));
  assert.match(p.prompts[0], /dependent tasks should run sequentially/);
  assert.equal(p.call("edit", p.file), undefined);
  assert.match(p.call("edit", "parser.ts").reason, /Use delegate/);
  // Exercise the real shell handoff with a local stand-in for the paid model call.
  writeFileSync(join(p.ctx.cwd, "pi"), '#!/bin/sh\nprintf "%s %s\\n" "$PI_PLAN_WORKER" "$*"\ncat\n', { mode: 0o700 });
  let dir = "";
  p.api.exec = async (cmd, args) => {
    assert.equal(cmd, "rex");
    assert.ok(args.includes("--wait") && args.includes("--focus=false"));
    assert.equal(args[args.indexOf("-s") + 1], "test-session");
    dir = args[args.indexOf("pi-plan", args.indexOf("--")) + 1];
    const [shell, ...argv] = args.slice(args.indexOf("--") + 1);
    const result = spawnSync(shell, argv, { cwd: p.ctx.cwd, env: { ...process.env, PATH: `${p.ctx.cwd}:${process.env.PATH}` } });
    return { code: result.status };
  };
  const text = (await p.delegate()).content[0].text;
  assert.match(text, /1 -p --no-session --no-mcp --tools read,grep/);
  assert.match(text, /Review \$\(touch unexpected\)/);
  assert.doesNotMatch(text, /private context/);
  assert.ok(dir && !existsSync(dir));
  assert.ok(!existsSync(join(p.ctx.cwd, "unexpected")));
  const first = (await p.delegate(["parser.ts"], "Implement parser")).content[0].text;
  const next = (await p.delegate(["parser.ts"], "Test parser")).content[0].text;
  assert.match(first, /--tools read,grep,bash,write,edit/);
  assert.match(first, /Implement parser/);
  assert.match(next, /Test parser/);
  assert.doesNotMatch(next, /Implement parser|private context/);
  p.settle();
  assert.ok(!p.api.getActiveTools().includes("delegate"));
  await assert.rejects(p.delegate(), /requires/);
});

test("local execution stays available in Rex and is the default outside Rex", async t => {
  for (const rex of [true, false]) {
    const p = setup(t, rex);
    writeFileSync(p.file, "## Gate 1: Parser");
    await p.command(rex ? "run local" : "run");
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.ok(!p.api.getActiveTools().includes("delegate"));
      assert.equal(p.call("edit", "parser.ts"), undefined);
      await assert.rejects(p.delegate(), /requires/);
      if (!attempt) {
        p.settle();
        await p.startGoal("resume");
      }
    }
  }
});

test("a standalone goal can delegate and interrupting closes only the worker block", async t => {
  const p = setup(t);
  await p.startGoal("Review parser");
  assert.ok(p.api.getActiveTools().includes("delegate"));
  const calls: string[][] = [];
  p.api.exec = async (_, args) => {
    calls.push(args);
    return { killed: true, stdout: JSON.stringify({ block_ids: ["block:worker"] }) };
  };
  await assert.rejects(p.delegate(), /interrupted/);
  assert.deepEqual(calls[1], ["block", "close", "-s", "test-session", "block:worker"]);
});

test("rejects conflicts and excess workers, releases slots after failures", async t => {
  const p = setup(t);
  writeFileSync(p.file, "## Gate 1");
  await p.command("run");
  await assert.rejects(p.delegate([".plan/plan.md"]), /Invalid/);
  const pending = Promise.withResolvers<any>();
  p.api.exec = () => pending.promise;
  const first = p.delegate(["parser.ts"]);
  await assert.rejects(p.delegate(["./parser.ts"]), /Already assigned/);
  const second = p.delegate();
  await assert.rejects(p.delegate(), /Two workers/);
  pending.resolve({ code: 1, stderr: "launch failed" });
  await Promise.all([first, second].map(result => assert.rejects(result, /launch failed/)));
  await assert.rejects(p.delegate(["parser.ts"]), /launch failed/);
});
