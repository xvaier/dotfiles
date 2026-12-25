---
name: clarify
description: Resolve unknowns in a design, question or implementation by building a decision tree and walking it with the user through AskUserQuestion, branch by branch, until no unreasonable assumptions remain. Use when the user asks to clarify, scope, or "grill" an idea, or when a request has several open decisions that would change what gets built.
argument-hint: "[topic, plan or file to clarify]"
---

# Clarify

Turn a fuzzy request into a set of explicit decisions. Map what's unknown as a tree, settle what you can yourself, and ask the user about the rest with AskUserQuestion until every leaf is decided or is a stated, reasonable default.

The subject is `$ARGUMENTS`. If that's empty, use the current conversation: the last request, plan or design under discussion.

## 1. Gather context before asking anything

Read the relevant code, docs, configs and earlier conversation first. Anything the codebase, CLAUDE.md, memory or a conventional default can answer is not a question for the user. Don't ask "TypeScript or JavaScript?" in a TypeScript repo.

## 2. Build the decision tree

List every unknown that would change the outcome, then arrange them as a tree:

- **Roots** are decisions that reshape everything below them: scope, goal, audience, approach. For example, "CLI or library?" comes before "which argument parser?".
- **Children** only exist under certain answers. "Which auth provider?" only matters if the answer to "Does it need auth?" is yes.
- **Siblings** are independent of each other and can be asked together.

Classify each node:

| Kind | Action |
|------|--------|
| Answerable from context | Resolve it yourself and note the evidence |
| Has a conventional default the user is unlikely to dispute | Assume it, and list it in the summary so the user can overrule |
| Changes what gets built, is costly to reverse, or is a matter of taste | Ask |

An assumption is unreasonable when a competent colleague might plausibly choose differently and redoing the work would cost real effort. Those are the ones worth asking about.

Show the tree briefly before the first question so the user can see where this is going. An indented list is enough:

```
- Storage: SQLite vs Postgres            [ask]
  - Migration tool                       [depends on storage]
- Config format: TOML                    [assumed: repo already uses TOML]
- Error reporting: stderr vs log file    [ask]
```

## 3. Walk the tree

Go breadth-first from the roots, because a root answer can prune whole subtrees.

Each round:

1. Pick the unresolved nodes whose parents are all settled.
2. Batch up to 4 independent siblings into one AskUserQuestion call. Never put a question in the same batch as one whose answer it depends on.
3. After the answers come in, update the tree: drop pruned branches, expand new children an answer exposed, and re-check whether any pending question now answers itself.
4. Repeat until no `[ask]` nodes remain.

If an answer comes back through "Other" and surprises you, treat it as new information. Re-examine the affected branch, because it may invalidate assumptions you made earlier.

## 4. Writing good questions

AskUserQuestion constraints: 1–4 questions per call, 2–4 options per question, `header` at most 12 characters. The user can always choose "Other", so never add one yourself.

- **Single select** for mutually exclusive choices: "Which database?"
- **multiSelect: true** when several options can apply together: "Which platforms must this support?"
- **preview** when the options are concrete artifacts worth comparing side by side: code shapes, API signatures, config snippets, ASCII layouts, directory structures. Single select only.
- Put your recommended option first and suffix its label with "(Recommended)". Only recommend when you have a reason, and give that reason in the description.
- Each option's description should state the consequence or trade-off, not repeat the label. "Simpler deploys, but no concurrent writers" beats "Use SQLite".
- Each question must make sense on its own. The user may only see the dialog, so name the thing being decided and briefly say why it matters.
- Ask about outcomes and constraints, not about your process. Never ask "Shall I proceed?" or "Is this plan OK?".
- If you're in plan mode, use AskUserQuestion for the questions and ExitPlanMode for plan approval.

## 5. Know when to stop

Stop when every remaining node is decided, resolved from context, or a default you'd defend. Don't ask about details that are cheap to change later. Most subjects need 2–4 rounds. If you're past 5, you're probably asking about leaves that don't matter. Assume them and move on.

## 6. Summarise

Finish with a compact record the user can scan and correct:

```
Decisions
- Storage: SQLite — single user, no concurrent writers
- Platforms: macOS, Linux

Assumed (say if any are wrong)
- Config in TOML, matching existing files
- Errors go to stderr

Still open
- Retention policy: deferred until usage data exists
```

Then carry on with the original task using these decisions. If the user only asked for clarification, stop after the summary.
