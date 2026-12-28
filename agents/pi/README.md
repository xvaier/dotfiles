# Pi configuration

## Install or update

Run as your regular user with Python 3 and Pi on PATH. The desktop and server symlink scripts call the corresponding profile. To apply Pi changes alone, run one of these from the checkout:

```sh
./agents/pi/setup.sh mac --dry-run
./agents/pi/setup.sh mac
# On a Linux server with Pi installed:
./agents/pi/setup.sh server --dry-run
./agents/pi/setup.sh server
```

Review changes before pulling: linked extension code runs with your account's permissions. After `git pull --ff-only`, rerun setup to pick up new or retired links, settings and instructions. Run `/reload` in Pi or restart for terminal-mode changes. Use the same Pi version and a Nerd Font in both terminals. Tested with Pi 1.10.0.

- `extensions/`, `themes/`, `keybindings.json` and `skills/<name>/SKILL.md` are shared. Put machine-class additions under `mac/` or `server/` using the same directory names. Keep private tools and packages outside this repository.
- Setup replaces the old whole-directory links with individual links under `~/.pi/agent` (or `$PI_CODING_AGENT_DIR`). It refuses conflicting resources before changing the profile. Move conflicting files aside manually. Other extensions, skills and packages stay in place.
- `settings.json` supplies the theme, startup, terminal, cursor, thinking and default tool preferences. The live settings file is private and writable. Packages, model choices, device ID and changelog state stay local. Edit tracked defaults, not runtime settings, to change both machines.
- Setup combines `agents/AGENTS.md` and the profile's `shell.md` inside a marked block in the live `AGENTS.md`. Keep local notes outside that block and project instructions in the project.
- With Rex and Pi on PATH, setup runs `rex skill setup --agent pi` using the local CLI. Dry runs skip Rex. Don't check the generated skill into Git.

## Extensions

| File | What it does |
|---|---|
| `ask-user.ts` | `ask_user` tool: single or multi-select menu with an "Other" text option. |
| `bash-guard.ts` | Asks before `rm -rf`, `sudo`, `chmod 777`, `dd of=/dev/…` and similar bash commands. |
| `mac/extensions/diagram.ts` (Mac only) | `/diagram [scope]` and `create_diagram`: local Excalidraw drafts in tmp. |
| `goal.ts` | `/goal <objective>` starts immediately; `/plan <task>` drafts first. Both use the same review loop. Plans delegate by default in Rex. |
| `minimal-transcript.ts` | One-line tool calls with a short output preview; `ctrl+o` expands. |
| `prompt-editor.ts` | Replaces the editor border with a `❯` prompt. |
| `quit.ts` | A bare `quit` or `exit` message exits, like `/quit`. |
| `session-title.ts` | Names a new session `repo: first prompt`. Rename with `/name`. |
| `slash-command-guard.ts` | Blocks mistyped `/commands` instead of sending them as a message. |
| `statusline.ts` | Two-line footer: model, thinking, context, cost, git branch, cwd and token counts. |
| `thinking-label.ts` | Nerd Font label for collapsed thinking blocks. |

## Diagrams

Requires the official `excalidraw` CLI on PATH (`excalidraw --help`) and an installed Chrome, Chromium, Edge or Firefox. No Excalidraw account is needed; the extension only uses local `mermaid` and `render` commands, never workspace uploads. Browser/font handling follows the CLI defaults.

- `/diagram` diagrams the current codebase's architecture.
- `/diagram src/auth — show the request flow` focuses on a module or flow.
- Ask for revisions in chat. Each `create_diagram` call creates a fresh private `pi-diagram-*` directory under the OS temp directory, preserving previous drafts.

Each draft contains `diagram.mmd`, editable `diagram.excalidraw`, `diagram.png` and CLI logs. Pi is instructed to inspect the source first and read the PNG to check readability. Nothing is automatically moved into the repository or deleted on exit. Temp files may be removed by the OS.

When satisfied, ask: “Move that draft to `docs/diagrams/auth`.” Pi uses its existing file tools to move the selected draft only after you choose a destination, without overwriting existing files. This is agent guidance, not a filesystem access restriction; the extension itself only writes to tmp.

## Plans

Start Pi in the project root. `/plan Add CSV export and document the CLI` lets Pi inspect files and write only `.plan/plan.md`. Review or edit that file before `/plan run`. The command itself approves execution. Use it again from the same directory after an interruption or in a fresh session. Keep one coordinator per checkout. Plans are ordinary project files, not automatically ignored by Git.

`/plan run` starts goal mode. The reviewer reads the current file whenever Pi would otherwise stop. Keep it under 12,000 characters. Use `# Objective` followed by ordered gates like:

```md
## Gate 1: CSV quoting
- [x] Handle commas and embedded quotes
Exit: CSV round-trip tests pass
Evidence: `npm test -- csv` passed all 12 cases
```

A gate needs checked items, a nonempty `Evidence:` line and reviewer confirmation. Each advance in consecutively verified gates refreshes the five-continuation budget once. The reviewer judges evidence; it doesn't run tests. Changing the objective heading or gate headings requires fresh approval with `/plan run`.

In Rex, drafting starts with a read-only scout. `/plan run` hands investigation and implementation to fresh workers, one gate or testable step at a time. Dependent steps run in order: the coordinator checks the result, records evidence and passes only the relevant findings into the next assignment. The coordinator's `edit` and `write` tools can only change `.plan/plan.md` during delegated execution. Use `/plan run local` if you want the coordinator to implement directly. Outside Rex, `/plan run` works locally by default.

`delegate` returns a short report, not worker transcripts or tool logs. It supports up to two concurrent workers for independent tasks and remains optional for standalone `/goal`. Workers need `pi` on the Rex login shell's PATH and use the coordinator's model. Read-only workers have no shell. Editing workers share the checkout and follow file assignments by instruction, not sandboxing. After an interruption, check Rex and the diff before resuming.

## Goal mode

Requires Pi 1.8.0's `agent_before_settle` hook. Start with `/goal <objective and acceptance criteria>`, for example:

```text
/goal Finish the CSV exporter. Pass the acceptance suite and document the CLI usage.
```

When Pi would otherwise go idle, a separate, tool-free call to the **active model** reviews the goal and bounded text excerpts from recent work. The reviewer can recommend another turn, mark the goal done, or pause for a blocker. This is a judgment call, not proof that tests passed. Give the worker concrete checks when you have them. Review calls use the configured provider and count toward model usage.

- `/goal status` shows the active or paused objective and, for plans, the recorded gate count and current gate.
- `/goal resume` restarts a paused goal with a fresh budget of five automatic continuations. The budget limits restarts, not individual tool calls. A failed review pauses rather than retrying.
- `/goal stop` disables automatic continuation; press `Esc` to interrupt the current work. `Esc` also pauses an active goal so it won't restart on its own.

Goal mode is off by default, does not change tool approvals, and is not rearmed after reload, session changes, or tree navigation.

## Tests

```sh
agents/pi/tests/run.sh
```

Resolves `@earendil-works/*` from the managed Pi install. For an npm install under `~/.local`, run `PI_NODE_MODULES="$HOME/.local/lib/node_modules" agents/pi/tests/run.sh`.
