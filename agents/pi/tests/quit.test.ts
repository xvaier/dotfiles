import assert from "node:assert/strict";
import { test } from "node:test";
import extension from "../extensions/quit.ts";

for (const command of ["quit", "exit"]) test(`bare ${command} requests graceful shutdown without overriding built-in /quit`, () => {
  let input: Function;
  let shutdowns = 0;
  const ctx = { shutdown() { shutdowns++; } };
  extension({
    registerCommand() { assert.fail("Keep Pi's built-in /quit command"); },
    on(name: string, handler: Function) { assert.equal(name, "input"); input = handler; },
  } as any);
  assert.deepEqual(input!({ text: ` ${command} `, source: "interactive" }, ctx), { action: "handled" });
  assert.equal(shutdowns, 1);
  for (const event of [
    { text: `${command} this task`, source: "interactive" },
    { text: `${command}\nmore text`, source: "interactive" },
    { text: command, source: "rpc" },
    { text: command, source: "extension" },
    { text: command, source: "interactive", images: [{}] },
  ]) assert.equal(input!(event, ctx), undefined);
  assert.equal(shutdowns, 1);
});
