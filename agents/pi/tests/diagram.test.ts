import assert from "node:assert/strict";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { test } from "node:test";
import extension from "../mac/extensions/diagram.ts";

function setup(exec: Function) {
  let tool: any;
  let command: any;
  const messages: any[] = [];
  extension({
    registerTool(value: any) { tool = value; },
    registerCommand(name: string, value: any) {
      assert.equal(name, "diagram");
      command = value;
    },
    exec,
    sendUserMessage(...args: any[]) { messages.push(args); },
  } as any);
  return { tool, command, messages };
}

const success = { code: 0, stdout: "ok", stderr: "", killed: false, truncated: false };

test("diagram command defaults to architecture, scopes requests and queues while busy", async () => {
  const { command, messages } = setup(() => assert.fail("Command should delegate to the agent"));
  await command.handler("", { isIdle: () => true });
  await command.handler("src/auth request flow", { isIdle: () => false });
  assert.match(messages[0][0], /this codebase's architecture/);
  assert.match(messages[0][0], /Inspect the relevant source first/);
  assert.match(messages[0][0], /Only move.*explicitly request.*choose a destination/);
  assert.equal(messages[0][1], undefined);
  assert.match(messages[1][0], /src\/auth request flow/);
  assert.deepEqual(messages[1][1], { deliverAs: "followUp" });
});

test("each revision creates a private draft with source, editable scene and preview", async () => {
  const calls: any[] = [];
  const directories: string[] = [];
  const { tool } = setup(async (command: string, args: string[], options: any) => {
    calls.push({ command, args, options });
    await writeFile(args[3], args[0] === "mermaid" ? '{"type":"excalidraw"}' : "PNG");
    return success;
  });
  const signal = new AbortController().signal;
  try {
    for (let i = 0; i < 2; i++) {
      const result = await tool.execute("id", { mermaid: "flowchart LR\n A --> B" }, signal);
      const { directory, source, scene, preview } = result.details;
      directories.push(directory);
      assert.equal((await stat(directory)).mode & 0o777, 0o700);
      assert.equal(await readFile(source, "utf8"), "flowchart LR\n A --> B");
      assert.equal(await readFile(scene, "utf8"), '{"type":"excalidraw"}');
      assert.equal(await readFile(preview, "utf8"), "PNG");
      assert.match(result.content[0].text, /user chooses a final destination/);
    }
    assert.notEqual(directories[0], directories[1]);
    assert.deepEqual(calls.map((call) => [call.command, call.args[0]]), [
      ["excalidraw", "mermaid"], ["excalidraw", "render"],
      ["excalidraw", "mermaid"], ["excalidraw", "render"],
    ]);
    for (const call of calls) {
      assert.equal(call.options.cwd, dirname(call.args[1]));
      assert.equal(call.options.signal, signal);
      assert.equal(call.options.timeout, 60_000);
    }
  } finally {
    await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
  }
});

test("CLI failure preserves the draft and full bounded log without rendering", async () => {
  let directory = "";
  let calls = 0;
  const { tool } = setup(async (_command: string, _args: string[], options: any) => {
    directory = options.cwd;
    calls++;
    return { ...success, code: 1, stderr: "syntax error\n".repeat(1000) };
  });
  try {
    await assert.rejects(tool.execute("id", { mermaid: "invalid" }), (error: Error) => {
      assert.match(error.message, /Draft retained/);
      assert.match(error.message, /mermaid.log/);
      assert.ok(error.message.length < 5000);
      return true;
    });
    assert.equal(calls, 1);
    assert.equal(await readFile(`${directory}/diagram.mmd`, "utf8"), "invalid");
    assert.equal(await readFile(`${directory}/mermaid.log`, "utf8"), "ok\n" + "syntax error\n".repeat(1000));
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

test("missing output is a failure, even when CLI exits successfully", async () => {
  let directory = "";
  const { tool } = setup(async (_command: string, _args: string[], options: any) => {
    directory = options.cwd;
    return success;
  });
  try {
    await assert.rejects(tool.execute("id", { mermaid: "graph LR; A-->B" }), /Draft retained/);
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

test("empty source and pre-aborted requests do not invoke the CLI", async () => {
  const { tool } = setup(() => assert.fail("Must not invoke CLI"));
  await assert.rejects(tool.execute("id", { mermaid: "  " }), /must not be empty/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(tool.execute("id", { mermaid: "graph LR; A-->B" }, controller.signal), /abort/i);
});
