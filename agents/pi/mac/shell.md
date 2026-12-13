## Shell
My shell is zsh with zim's `environment` module, so `NO_CLOBBER`, `EXTENDED_GLOB` and zsh's default `NOMATCH` are all on. Bash habits break in a few predictable ways:
- `>` fails with "file exists" on an existing file. Use `>|` to overwrite deliberately. `>>` also fails on a missing file, so use `>>|` or create the file first. For anything non-trivial, use the Write tool instead of redirecting.
- Unmatched globs are errors, not literals. Quote anything with `?`, `*`, `[`, `^`, `~` or `#` in it: URLs with query strings, `find -name '*.ts'`, `git reset 'HEAD^'` (or use `HEAD~1`).
- Unquoted `$var` is not word-split. Use an array (`files=(a b); cmd $files`) or `${=var}` if splitting is the goal.
- Tools are macOS/BSD, not GNU: `sed -i ''`, no `grep -P`, `date` and `stat` flags differ.
- If a script needs bash semantics, write it with a `#!/usr/bin/env bash` shebang or run it with `bash -c`, rather than fighting zsh.
