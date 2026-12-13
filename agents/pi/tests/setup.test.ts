import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(path, "utf8");

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pi-profile-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const agent = join(home, ".pi/agent");
  const settings = join(agent, "settings.json");
  const extensions = join(agent, "extensions");
  const instructions = join(agent, "AGENTS.md");
  const checkout = join(home, "dotfiles/agents/pi");
  mkdirSync(checkout, { recursive: true });
  for (const name of ["setup.py", "settings.json", "keybindings.json", "mac", "server", "extensions", "themes", "../AGENTS.md"]) {
    cpSync(join(root, name), join(checkout, name), { recursive: true });
  }
  function setup(...args: string[]) {
    return spawnSync("python3", [join(checkout, "setup.py"), ...args], {
      encoding: "utf8", env: { HOME: home, PATH: process.env.PATH },
    });
  }
  function apply(...args: string[]) {
    const result = setup(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  return { agent, settings, extensions, instructions, setup, apply, checkout };
}

test("server shares UI without Mac tools, leaves private resources intact and converges", t => {
  const { agent, settings, extensions, instructions, apply } = fixture(t);
  apply("server", "--dry-run");
  assert.ok(!existsSync(agent));
  mkdirSync(extensions, { recursive: true });
  const state = { deviceId: "test", packages: ["./independent"], defaultModel: "example", lastChangelogVersion: "1" };
  writeFileSync(settings, JSON.stringify({ ...state, theme: "old" }));
  writeFileSync(instructions, "Local instructions\n");
  writeFileSync(join(extensions, "private.ts"), "local");
  apply("server");
  assert.deepEqual(JSON.parse(read(settings)), { ...state, ...JSON.parse(read(join(root, "settings.json"))) });
  assert.equal(read(join(extensions, "private.ts")), "local");
  assert.ok(existsSync(join(extensions, "statusline.ts")));
  assert.ok(!existsSync(join(extensions, "diagram.ts")));
  assert.ok(existsSync(join(agent, "themes/catppuccin-mocha.json")));
  assert.ok(existsSync(join(agent, "keybindings.json")));
  assert.match(read(instructions), /Linux server/);
  assert.doesNotMatch(read(instructions), /My shell is zsh/);
  assert.ok(read(instructions).endsWith("Local instructions\n"));
  assert.equal(apply("server"), "");
});

test("Mac migrates old links; switching profiles removes only the owned Mac link", t => {
  const { agent, settings, extensions, instructions, apply, checkout } = fixture(t);
  mkdirSync(agent, { recursive: true });
  for (const name of ["settings.json", "extensions", "themes", "keybindings.json"]) {
    symlinkSync(join(checkout, name), join(agent, name));
  }
  symlinkSync(resolve(checkout, "../AGENTS.md"), instructions);
  apply("mac");
  assert.ok(lstatSync(settings).isFile());
  assert.ok(lstatSync(extensions).isDirectory());
  assert.ok(lstatSync(join(extensions, "diagram.ts")).isSymbolicLink());
  assert.match(read(instructions), /My shell is zsh/);
  assert.equal(apply("mac"), "");
  symlinkSync(join(agent, "external"), join(extensions, "personal.ts"));
  apply("server");
  assert.ok(!readdirSync(extensions).includes("diagram.ts"));
  assert.ok(lstatSync(join(extensions, "personal.ts")).isSymbolicLink());
});

test("new shared skills follow the checkout without replacing server-only skills", t => {
  const { agent, apply, checkout } = fixture(t);
  const local = join(agent, "skills/local/SKILL.md");
  mkdirSync(join(agent, "skills/local"), { recursive: true });
  writeFileSync(local, "local");
  apply("server");
  const shared = join(checkout, "skills/review");
  mkdirSync(shared, { recursive: true });
  writeFileSync(join(shared, "SKILL.md"), "shared");
  apply("server");
  assert.equal(read(join(agent, "skills/review/SKILL.md")), "shared");
  rmSync(shared, { recursive: true });
  apply("server");
  assert.deepEqual(readdirSync(join(agent, "skills")), ["local"]);
  assert.equal(read(local), "local");
});

test("conflicts and malformed settings abort before changing the profile", t => {
  const { agent, settings, extensions, setup } = fixture(t);
  mkdirSync(extensions, { recursive: true });
  writeFileSync(join(extensions, "statusline.ts"), "independent");
  assert.notEqual(setup("mac").status, 0);
  assert.deepEqual(readdirSync(agent), ["extensions"]);
  assert.equal(read(join(extensions, "statusline.ts")), "independent");
  writeFileSync(settings, "{");
  assert.match(setup("server").stderr, /Expecting/);
  assert.equal(read(settings), "{");
});
