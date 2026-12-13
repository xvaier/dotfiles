#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Usage: %s [--dry-run]\n' "${0##*/}"
}

dry_run=0
if (( $# > 1 )); then
  usage >&2
  exit 2
fi
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=1 ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

if (( EUID == 0 )); then
  echo 'Run this as your regular user, not root.' >&2
  exit 1
fi

: "${HOME:?HOME must be set}"
dotfiles=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
config_home=${XDG_CONFIG_HOME:-$HOME/.config}
if [[ $config_home != /* ]]; then
  echo 'XDG_CONFIG_HOME must be an absolute path.' >&2
  exit 2
fi

conflicts=0
link() {
  local src="$dotfiles/$1" dest="$2"
  if [[ ! -e $src ]]; then
    printf 'Missing source: %s\n' "$src" >&2
    exit 1
  fi
  if [[ -L $dest && $(readlink "$dest") == "$src" ]]; then
    return 0
  fi
  if [[ -e $dest || -L $dest ]]; then
    printf 'Skipping existing path: %s\n' "$dest" >&2
    conflicts=1
    return 0
  fi

  printf '%s -> %s\n' "$dest" "$src"
  if (( ! dry_run )); then
    mkdir -p -- "$(dirname -- "$dest")"
    ln -s -- "$src" "$dest"
  fi
}

link server/nvim "$config_home/nvim"
link bat "$config_home/bat"
link server/gitconfig "$HOME/.gitconfig"
link git/global.gitignore "$config_home/git/ignore"
link server/bash.sh "$config_home/dotfiles/server.bash"

# Leave servers without Pi alone. A fresh login may not yet include ~/.local/bin.
if command -v pi >/dev/null || [[ -x $HOME/.local/bin/pi || -x $HOME/.pi/agent/bin/pi ]]; then
  "$dotfiles/agents/pi/setup.sh" server "$@"
fi

exit "$conflicts"
