"""Install the selected Pi profile without replacing independent resources."""
import argparse
import json
import os
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parent
AGENT = Path(os.environ.get('PI_CODING_AGENT_DIR') or Path.home() / '.pi/agent').expanduser().absolute()
START = '<!-- dotfiles:pi:start -->'
END = '<!-- dotfiles:pi:end -->'


def points_to(path, target):
    return path.is_symlink() and path.resolve() == target.resolve()


def read_local(path, legacy):
    if path.is_symlink() and not points_to(path, legacy):
        raise ValueError(f'Unmanaged symlink: {path}')
    return path.read_text() if path.exists() else ''


def settings():
    path = AGENT / 'settings.json'
    raw = read_local(path, ROOT / 'settings.json')
    current = json.loads(raw) if path.exists() else {}
    if not isinstance(current, dict):
        raise ValueError(f'Expected a JSON object: {path}')
    defaults = json.loads((ROOT / 'settings.json').read_text())
    # Older checkouts linked this file directly, so never import runtime keys.
    for key in ('theme', 'quietStartup', 'tuiMode', 'showHardwareCursor', 'hideThinkingBlock', 'defaultTools'):
        current[key] = defaults[key]
    current.setdefault('$schema', defaults['$schema'])
    return json.dumps(current, indent=2, ensure_ascii=False) + '\n'


def instructions(profile):
    source = ROOT.parent / 'AGENTS.md'
    path = AGENT / 'AGENTS.md'
    local = read_local(path, source)
    if path.is_symlink():
        local = ''
    block = '\n\n'.join([START, source.read_text().strip(), (profile / 'shell.md').read_text().strip(), END])
    if START not in local and END not in local:
        return block + '\n' + ('\n' + local if local else '')
    if local.count(START) != 1 or local.count(END) != 1 or local.index(START) > local.index(END):
        raise ValueError(f'Invalid dotfiles markers: {path}')
    return local.split(START)[0] + block + local.split(END)[1]


def plan(profile):
    # Validate every destination before making changes, including legacy directory links.
    changes = []
    for name, text in [('settings.json', settings()), ('AGENTS.md', instructions(profile))]:
        dest = AGENT / name
        if dest.is_symlink() or not dest.exists() or dest.read_text() != text:
            changes.append(('write', dest, text))

    def link(source, dest, migrating=False):
        if not migrating:
            if points_to(dest, source):
                return
            if dest.is_symlink() or dest.exists():
                raise ValueError(f'Conflicting resource: {dest}')
        changes.append(('link', dest, source))

    link(ROOT / 'keybindings.json', AGENT / 'keybindings.json')
    for folder in ('extensions', 'themes', 'skills'):
        directory = AGENT / folder
        migrating = directory.is_symlink() and folder != 'skills' and points_to(directory, ROOT / folder)
        if migrating:
            changes.append(('unlink', directory, None))
        elif directory.is_symlink() or (directory.exists() and not directory.is_dir()):
            raise ValueError(f'Unmanaged resource directory: {directory}')

        sources = {}
        for base in (ROOT, profile):
            for source in sorted((base / folder).glob('*')):
                if source.name.startswith('.'):
                    continue
                if folder == 'skills' and not (source / 'SKILL.md').is_file():
                    continue
                if source.name in sources:
                    raise ValueError(f'Duplicate resource: {source.name}')
                sources[source.name] = source
        if not migrating and directory.exists():
            for dest in directory.iterdir():
                if not dest.is_symlink():
                    continue
                # Only retire links pointing at the same name in our own source trees.
                targets = [base / folder / dest.name for base in (ROOT, ROOT / 'mac', ROOT / 'server')]
                if Path(os.readlink(dest)) in targets and dest.name not in sources:
                    changes.append(('unlink', dest, None))
        for name, source in sources.items():
            link(source, directory / name, migrating)
    return changes


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('profile', choices=['mac', 'server'])
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    for action, dest, value in plan(ROOT / args.profile):
        print(f'{action}: {dest}')
        if args.dry_run:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        if action == 'unlink':
            dest.unlink()
        elif action == 'link':
            dest.symlink_to(value)
        else:
            # Replace the legacy symlink itself, never write through it to Git.
            with tempfile.TemporaryDirectory(dir=dest.parent) as staging:
                temp = Path(staging) / dest.name
                temp.write_text(value)
                temp.replace(dest)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError) as error:
        raise SystemExit(f'Pi setup: {error}')
