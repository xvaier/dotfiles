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
| `goal.ts` | `/plan init <objective>` starts Implan, a project manager with background Pi workers. `/goal` and legacy single-file plans remain available. |
| `minimal-transcript.ts` | One-line tool calls with a short output preview; `ctrl+o` expands. |
| `prompt-editor.ts` | Replaces the editor border with a `❯` prompt. |
| `quit.ts` | A bare `quit` or `exit` message exits, like `/quit`. |
| `session-title.ts` | Names a new session `repo: first prompt`. Rename with `/name`. |
| `slash-command-guard.ts` | Blocks mistyped `/commands` instead of sending them as a message. |
| `statusline.ts` | Two-line footer: model, thinking, context, cost, git branch, cwd and token counts. |
| `thinking-label.ts` | Nerd Font label for collapsed thinking blocks. |

### Confirmations

Implan, legacy plan replacement, and the shell guard share an inline decision panel. The safe action is selected first. Use ←/→ to choose, Enter to apply, or Esc to cancel. For execution approvals, Tab and Shift+Tab switch between Summary, Tasks and Files. ↑/↓ scroll long lists without moving the warning or actions. Switching sections resets the selection to Cancel. Shared paths appear once with their task IDs. Pi's built-in dialogs are unchanged.

## Diagrams

Requires the official `excalidraw` CLI on PATH (`excalidraw --help`) and an installed Chrome, Chromium, Edge or Firefox. No Excalidraw account is needed; the extension only uses local `mermaid` and `render` commands, never workspace uploads. Browser/font handling follows the CLI defaults.

- `/diagram` diagrams the current codebase's architecture.
- `/diagram src/auth — show the request flow` focuses on a module or flow.
- Ask for revisions in chat. Each `create_diagram` call creates a fresh private `pi-diagram-*` directory under the OS temp directory, preserving previous drafts.

Each draft contains `diagram.mmd`, editable `diagram.excalidraw`, `diagram.png` and CLI logs. Pi is instructed to inspect the source first and read the PNG to check readability. Nothing is automatically moved into the repository or deleted on exit. Temp files may be removed by the OS.

When satisfied, ask: “Move that draft to `docs/diagrams/auth`.” Pi uses its existing file tools to move the selected draft only after you choose a destination, without overwriting existing files. This is agent guidance, not a filesystem access restriction; the extension itself only writes to tmp.

## Implan

Start interactive Pi **at the coordinator Git root**. Run `/plan init Add CSV export` to opt in. This creates a private `.implan/` and adds `/.implan/` to Git's local `info/exclude` if necessary. It won't use tracked planning files. Keep one coordinator per checkout. No migration from `.plan`.

- Chat with the PM to draft and refine the project. It has only `implan` and `ask_user`, even while paused. A scout can investigate without shell or editing tools before execution approval.
- `/plan` expands or collapses the project strip above the editor. With the editor empty, use ↑/↓ to select, Enter to inspect checks, dependencies and handoffs, and Esc to go back or collapse. Handoffs appear newest first. Select one with ↑/↓ and press Enter to read its formatted report. Esc returns to the same row. The strip shows accepted tasks, active milestone, blockers, workers and elapsed time. Typing in chat keeps normal editor controls.
- `/plan run` asks you to approve the current scope. The PM assigns ready work, reads reports, orders fixes and accepts reviewed results. Chat stays available. Confirm a proposed decision to replace `Blocked:` with `Decision:` without stopping other tickets. Other scope changes need fresh approval.
- `/plan run here` explicitly approves **one worker at a time in the original checkout**. Use this for repositories without a first commit or with untracked assets. The PM stays restricted. No Worktrunk checkout, copying, staging or automatic rollback. Inspect `Files:` before confirming and back up irreplaceable files. In-place checks stream only declared ticket files (including large or ignored assets); changes elsewhere are not detected. Resume in the same mode. Plain `/plan run` never falls back to this mode.
- In Rex, Implan reports the project title and percentage of linked tasks accepted while working or blocked (OSC 7501). Each worker has a named child record, e.g. `W1 · A1 · Implementing`, without an invented percentage. Finishing a PM turn doesn't count as completion. Pi's active turns and dialogs take priority; otherwise Rex shows working, blocked on approval or a decision, idle on pause, error on failure, or done when every task is accepted. `/plan off` restores Pi's normal reporting. Set `PI_PROGRAM_STATUS=0` before launching Pi to disable reporting.
- Reopening an unfinished Pi session at startup or through `/resume` shows the restored project, accepted count, interrupted tasks and unverified workers. **Inspect** opens the board. **Resume** opens the normal approval in the previous ticket's execution mode. Esc or **Leave paused** starts nothing. Unknown workers require `/plan recover` first. Rex can reopen the session using Pi's own OSC 7577 support; Implan doesn't install trust rules.
- `/reload` hands live workers, their reports and the remaining dispatch budget to the replacement extension in the same Pi session. Scope changes revoke approval. If Implan doesn't reconnect within 30 seconds, it stops the workers. This does not keep workers alive across Pi restarts.
- `/plan pause` interrupts workers and revokes execution approval. Aborting the PM with Esc also pauses. Partial edits are **not** rolled back. `/plan off` exits PM mode and restores tools. A reopened PM session starts without execution approval. From a fresh session, use `/plan` to reattach.
- An interrupted assignment is flagged in the strip and its handoff history. Inspect partial edits before resuming with `/plan run` or `/plan run here`. An interrupted fix can continue from the outstanding rejection for the same task and checkout. The repaired candidate still needs a fresh passing review.
- After a crash, check `git worktree list`, worker PIDs and the actual changes. `/plan recover` holds live workers and asks before marking an unknown assignment interrupted. It never retries. Use `/plan run` after reconciliation.

### Project cost

The footer is still session-only. The project strip shows an estimated total. Expand `/plan` for the PM/worker split and open a handoff for its cost. PM costs include only entries during Implan mode across sessions attached to this project. Reopening the same entries doesn't charge them twice. Worker costs include scouts, reviews, retries and failed attempts, using Pi's JSON usage events. Figures use Pi's model pricing, not an invoice or subscription balance.

`partial` means a worker is still running or some history may be missing. Old unsaved worker usage cannot be reconstructed. Earlier PM entries can be counted when you reopen the corresponding Implan session. `.implan/other/.costs.json` stores PM entry identifiers and costs, and worker receipts store worker totals. Neither requires saving worker transcripts.

### Plan format

`overview.md` contains the objective, constraints, decisions and ordered Markdown links such as `[CSV](milestones/csv.md)`. Only linked milestones count. `other.md` is an unapproved inbox. Use `other/<slug>.md` for research or scratch notes. `other/.runs.json` holds private worker receipts; don't edit it. No commands, credentials or raw logs belong in the plan.

```md
# CSV export
Preserve field values through a round trip.

- [ ] C1 Quote embedded newlines
  Files: src/csv.ts, tests/csv.test.ts
  Check: Round-trip quoted CRLF without losing a character.
  Related: C2
- [ ] C2 Write the usage example
  Files: README.md
  Blocked: Which filename should the example use?
  Check: Example matches CLI help.
- [ ] C3 Verify the exporter
  Needs: C1
  Check: Run the full CSV suite and report failures.
```

Use unique task IDs, one metadata field per indented line directly under a task. `Needs:` blocks; `Related:` does not. List exact comma-separated `Files:` for edits; omit for research or verification. A root task defaults to its own ticket. Dependent tasks inherit the first prerequisite's ticket; for a join, give all prerequisite roots the same `Ticket: export` so the worker sees all changes. The PM rejects cycles and cross-ticket dependencies rather than merging branches. A checked box alone is unverified.

### Workers and boundaries

Requires `pi` on PATH. Isolated execution also requires Worktrunk `wt` and a Git baseline. Each assignment runs a fresh noninteractive Pi process using the current model, without MCP or a saved session. No Rex dependency. These calls incur separate model usage. In isolated mode, up to two disjoint tickets run concurrently; each ticket gets an `implan-…` branch via `wt switch --create` from Worktrunk's default base, without hooks. Uncommitted coordinator changes are not copied. The PM gets eight execution assignments per approval or acceptance before it must ask again.

Implementation and fix workers get file and shell tools; test and independent review workers get inspection tools and shell. **This is not a sandbox.** Run only in trusted repositories. Workers are instructed not to commit, publish or edit outside scope. In isolated mode the runner checks HEAD and nonignored changed files after work, including new files. A passing review must include evidence and match the candidate at acceptance. The reviewer is a model, not proof that checks ran. For isolated workers, acceptance means reviewed **in the ticket checkout**, not integrated. Inspect and integrate worktrees separately. No automatic commits, pushes, merges or removal.

## Legacy plans (without `.implan/`)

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
