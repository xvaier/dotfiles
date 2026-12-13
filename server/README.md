# Server profile

Use `symlink-server.sh` instead of the desktop `symlink.sh`. Run it as your regular user. It never installs packages, fetches secrets, or changes your login shell.

## Packages

On Debian or Ubuntu, have an administrator install the tools you want:

```sh
apt install git neovim bat ripgrep fzf
```

Use Neovim 0.9+ for the bundled `habamax` theme. The server entry point shares desktop editing options but skips plugins, parser downloads, LSP setup and clipboard integration. `ripgrep` powers `:grep` if present. `fzf` is optional for shell use.

## Setup

From a checkout of the public repository, kept in place for the symlinks:

```sh
./symlink-server.sh --dry-run
./symlink-server.sh
```

Existing paths are skipped and reported with exit status 1. Other links still install. Review conflicts manually; rerunning leaves the script's links alone. Configs use `$XDG_CONFIG_HOME` or `~/.config` by default, except for `~/.gitconfig`.

If Pi is installed, this also runs the [Pi server profile](../agents/pi/README.md) using Python 3. It applies shared display preferences, keybindings, instructions and individual resource links without installing Mac-only extensions. With Rex and Pi on PATH it also sets up Rex's Pi skill. To update Pi alone, run `./agents/pi/setup.sh server` after reviewing and pulling changes.

Build bat's theme cache after linking and whenever the theme changes:

```sh
batcat cache --build  # use bat instead of batcat where applicable
```

To opt into the shell settings, add this line to `~/.bashrc`:

```bash
source "${XDG_CONFIG_HOME:-$HOME/.config}/dotfiles/server.bash"
```

This adds `~/.local/bin` to PATH, sets `EDITOR` to `nvim` if available and unset, and aliases `bat` to `batcat` when needed.

Git reads `~/.gitconfig.local` last. Keep identity, signing and other host-specific settings there. Use `git config --file ~/.gitconfig.local` rather than `git config --global` to avoid editing the tracked symlink target.
