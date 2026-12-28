# Working with me
- When a request has open decisions or when you need me to choose between options, use the AskUserQuestion tool, not a text list. Put the explanation in the question and the option descriptions.
- Finish the whole task as given by me. Don't stop to ask whether to continue; end with what is left only if something is blocked.
- For several independent tickets, use one subagent per ticket, each in its own worktree.
- Prefer the simplest design that works. Don't add abstractions, workarounds or dependencies I didn't ask for without confirming first.
- When asked for options for designs, prepare 3-6 options using the most appropriate medium for easy review.

# Writing
- Be direct and short. State the point, then support it.
- No filler or LLM phrasing in prose. If a sentence adds no information, cut it. Show the data.

# Coding Preferences
- Simple, clean code. Prefer clarity over cleverness.
- Comments only when the code isn't self-explanatory.
- Concise but readable—don't sacrifice understanding for brevity.
- Avoid tight coupling, but don't over-abstract. The right abstraction is worth waiting for.

## Testing
- Test behavior, not implementation. Lock in what the code does, not how.
- Avoid mocks unless there's no practical alternative (network, filesystem, etc.)—prefer real objects so tests break when code drifts.
- Write enough tests to catch regressions, not every permutation.

# Planning
- Plans should be concise and human readable, while still covering the whole plan and conveying intent.

# Git and merge requests
- Do not commit or push without explicit approval.
- By default, use one worktree and branch per change, cut from the default branch, and never push to the default branch. A personal repository where I'm the sole contributor may explicitly override these defaults in its root `AGENTS.md`.
- Create worktrees with `wt switch --create <branch>`, never in /tmp or a sibling directory. Remove a worktree with `wt remove` once its MR is merged.
- Open MRs only when I ask. Open them as drafts: no template, reviewers, assignees, or description unless I give you one. Title them `scope: description`, in lowercase.
- Keep MRs reviewable. Split a large change into 2–3 that can merge independently rather than a long stack.
- Rebase a stack with `wt stack restack`, then report what `wt stack check` shows. Don't rebase stack branches by hand.
- After pushing, watch the pipeline and fix failures before reporting the work done.
- Commit locally with `--no-gpg-sign`. I sign with `git resign <base>` before a push; tell me when commits are ready.
