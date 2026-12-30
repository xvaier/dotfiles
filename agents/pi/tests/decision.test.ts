import assert from "node:assert/strict";
import test from "node:test";
import { getKeybindings, visibleWidth, type Component } from "@earendil-works/pi-tui";
import guard from "../extensions/bash-guard.ts";

function shell() {
  let call!: Function;
  let panel!: Component;
  const controller = new AbortController();
  guard({ on(_: string, hook: Function) { call = hook; } } as any);
  const ui = {
    custom(factory: Function) {
      return new Promise(resolve => {
        const plain = (_: string, s: string) => s;
        panel = factory({ terminal: { rows: 20 }, requestRender() {} }, { fg: plain, bg: plain, bold: String }, getKeybindings(), resolve);
      });
    },
  };
  const result = call({ toolName: "bash", input: { command: "rm -rf dist/\necho \x1b[2J" } },
    { mode: "tui", hasUI: true, signal: controller.signal, ui });
  return { panel, result, controller, key: (data: string) => panel.handleInput!(data) };
}

test("shell permission shows the command, escapes controls and defaults to Deny", async () => {
  const request = shell();
  const lines = request.panel.render(40);
  assert.ok(lines.every(line => visibleWidth(line) <= 40));
  const output = lines.join("\n");
  assert.match(output, /rm -rf dist\/\necho \\u001b/);
  assert.match(output, /\[ Deny \].*Allow once/);
  request.key("\r");
  assert.equal((await request.result).block, true);
});

test("only explicit confirmation allows the command; escape and abort override selection", async () => {
  for (const action of ["escape", "abort", "confirm"]) {
    const request = shell();
    request.key("\x1b[C");
    if (action === "abort") request.controller.abort();
    else request.key(action === "escape" ? "\x1b" : "\r");
    assert.equal((await request.result)?.block, action === "confirm" ? undefined : true);
  }
});
