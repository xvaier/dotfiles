#!/usr/bin/env bash
# Source from ~/.bashrc if wanted.
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac

if command -v nvim >/dev/null 2>&1; then
  export EDITOR="${EDITOR:-nvim}"
fi

if ! command -v bat >/dev/null 2>&1 && command -v batcat >/dev/null 2>&1; then
  alias bat=batcat
fi
