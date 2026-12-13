#!/usr/bin/env bash
set -euo pipefail

if (( EUID == 0 )); then
  echo 'Run Pi setup as your regular user, not root.' >&2
  exit 1
fi

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
python3 "$here/setup.py" "$@"
for arg in "$@"; do
  case "$arg" in
    --dry-run|-h|--help) exit 0 ;;
  esac
done

# Rex supplies a version-specific skill. Don't copy the generated stub between hosts.
if command -v rex >/dev/null && command -v pi >/dev/null; then
  rex skill setup --agent pi
fi
