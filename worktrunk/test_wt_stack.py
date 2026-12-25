#!/usr/bin/python3
"""Runs wt-stack in real repositories. Only glab, gh and hunk are faked."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parent / "wt-stack"


class Stack(unittest.TestCase):
    """origin/main <- one <- two <- three, with two in a worktree, plus a separate MR."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name).resolve()
        (self.tmp / "bin").mkdir()
        (self.tmp / "gitconfig").write_text("[user]\nname=T\nemail=t@example.com\n[init]\ndefaultBranch=main\n")
        self.env = dict(
            os.environ, PATH=f"{self.tmp}/bin:{os.environ['PATH']}", HOME=str(self.tmp),
            GIT_CONFIG_GLOBAL=str(self.tmp / "gitconfig"), GIT_EDITOR="true",
        )
        self.env.pop("WT_STACK_REVIEW", None)
        self.repo = self.tmp / "app"
        self.sh(f"git init -q --bare {self.tmp}/gitlab/app.git && git init -q {self.repo}", self.tmp)
        self.write("base.txt", "".join(f"line {i}\n" for i in range(1, 31)))
        self.sh(f"git add . && git commit -qm base && git remote add origin {self.tmp}/gitlab/app.git")
        for name in ("one", "two", "three"):
            self.sh(f"git checkout -qb {name} && echo {name} > {name}.txt && git add . && git commit -qm 'add {name}'")
        self.sh("git checkout -q -b alone main && git commit -q --allow-empty -m alone && git checkout -q main")
        self.sh("git push -q origin --all && git worktree add -q .worktrees/two two")
        self.two = self.repo / ".worktrees/two"
        self.fake("glab", "cat " + str(self.tmp / "mrs.json"))
        self.fake("hunk", f'echo "$PWD $@" >> {self.tmp}/reviews')
        targets = {"one": "main", "two": "one", "three": "two", "alone": "main"}
        (self.tmp / "mrs.json").write_text(json.dumps([
            dict(iid=9 - i, title=f"Draft: Add {b}" if b == "three" else f"Add {b}", source_branch=b,
                 target_branch=t, draft=b == "three", web_url="u")
            for i, (b, t) in enumerate(targets.items())
        ]))

    def fake(self, name, script):
        path = self.tmp / "bin" / name
        path.write_text("#!/bin/sh\n" + script + "\n")
        path.chmod(0o755)

    def write(self, name, text, where=None):
        ((where or self.repo) / name).write_text(text)

    def sh(self, script, cwd=None):
        return subprocess.run(["sh", "-ec", script], cwd=cwd or self.repo, env=self.env, check=True,
                              text=True, capture_output=True).stdout.strip()

    def stack(self, *arguments, cwd=None, code=0):
        result = subprocess.run([str(TOOL), *arguments], cwd=cwd or self.repo, env=self.env, text=True, capture_output=True)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def rows(self):
        return {r["branch"]: r for stack in json.loads(self.stack("--format=json")) for r in stack}

    def change_line(self, number, text, where=None):
        path = (where or self.repo) / "base.txt"
        lines = path.read_text().splitlines()
        lines[number - 1] = text
        path.write_text("\n".join(lines) + "\n")

    def move_main(self, number=30, text="from main"):
        self.sh("git checkout -q main")
        self.change_line(number, text)
        self.sh("git commit -qam upstream && git push -q origin main")

    def test_groups_mrs_into_stacks_from_their_base(self):
        stacks = json.loads(self.stack("--format=json"))
        self.assertEqual([[r["branch"] for r in s] for s in stacks], [["alone"], ["one", "two", "three"]])

    def test_fills_worktrunks_stack_column(self):
        config = TOOL.with_name("config.toml")
        self.stack()
        shown = self.sh(f"wt --config {config} list --branches --format=json")
        columns = {i["branch"]: i.get("display", {}).get("columns", i.get("columns")) for i in json.loads(shown)["items"]}
        self.assertEqual(columns["two"], {"Stack": "!9 2/3"})
        self.assertFalse(columns["alone"])

        (self.tmp / "mrs.json").write_text("[]")
        self.stack()
        self.assertEqual(self.sh("git config --get-regexp '[.]stack$' || true"), "", "merged MRs leave the column")

    def test_wt_review_reviews_the_branch_it_is_given(self):
        config = TOOL.with_name("config.toml")
        (self.tmp / "bin/wt-stack").symlink_to(TOOL)
        self.sh(f"wt --config {config} review two < /dev/null")
        self.assertIn(f"{self.two} diff ", (self.tmp / "reviews").read_text())

    def test_lists_github_prs(self):
        self.fake("gh", """echo '[{"number":3,"title":"PR","headRefName":"one","baseRefName":"main","isDraft":false,"url":"u"}]'""")
        self.sh("git remote set-url origin https://github.com/x/app.git")
        self.assertIn("#3", self.stack())

    def test_reviews_only_the_mrs_own_changes(self):
        self.stack("review", "mr:8")
        self.stack("review", "three")
        first, second = (self.tmp / "reviews").read_text().splitlines()
        one, two, three = self.sh("git rev-parse one two three").split()
        self.assertEqual(first, f"{self.two} diff {one}", "a worktree's uncommitted changes are included")
        self.assertEqual(second, f"{self.repo} diff {two}..{three}")

    def test_marks_mrs_whose_parent_changed(self):
        self.assertFalse(self.rows()["three"]["restack"])
        self.sh("echo more >> two.txt && git commit -qa --amend --no-edit", self.two)
        rows = self.rows()
        self.assertEqual([rows[b]["restack"] for b in ("one", "two", "three")], [False, False, True])
        self.assertEqual(rows["two"]["remote"], [1, 1])

    def test_restacks_after_a_parent_was_amended(self):
        self.sh("echo more >> two.txt && git commit -qa --amend --no-edit", self.two)
        self.stack("restack", cwd=self.two)
        self.assertEqual(self.sh("git log --format=%s main..three"), "add three\nadd two\nadd one")
        self.assertEqual(self.sh("git show three:two.txt"), "two\nmore")

    def test_restacks_onto_the_latest_main_without_pushing(self):
        self.move_main()
        remote = self.sh("git ls-remote origin three")
        out = self.stack("restack", "three")
        self.assertEqual(self.sh("git log --format=%s main..three"), "add three\nadd two\nadd one")
        self.assertEqual(out.count("has the same commits"), 3, out)
        self.assertEqual(self.sh("git ls-remote origin three"), remote)
        self.assertEqual(self.sh("git worktree list").count("\n"), 1, "no temporary worktree is left")
        self.assertIn("three is up to date", self.stack("restack", "three"))

    def test_pushes_the_restacked_branches(self):
        self.move_main()
        self.stack("restack", "three")
        remote = self.sh("git ls-remote origin")
        self.assertIn("Would push two", self.stack("push", "three", "--dry-run"))
        self.assertEqual(self.sh("git ls-remote origin"), remote)
        out = self.stack("push", "three")
        self.assertEqual(out.count("Pushed"), 3, out)
        for branch in ("one", "two", "three"):
            self.assertEqual(self.sh(f"git ls-remote origin {branch}").split()[0], self.sh(f"git rev-parse {branch}"))
        self.assertIn("Nothing to push", self.stack("push", "three"))

    def test_dry_run_changes_nothing(self):
        self.sh("echo more >> two.txt && git commit -qa --amend --no-edit", self.two)
        before = self.sh("git for-each-ref")
        self.assertIn("Would move 1 commit of three onto two", self.stack("restack", "two", "--dry-run"))
        self.assertEqual(self.sh("git for-each-ref"), before)

    def test_refuses_to_restack_over_uncommitted_changes(self):
        self.move_main()
        self.write("two.txt", "edited\n", self.two)
        self.assertIn("has uncommitted changes", self.stack("restack", "two", code=1))
        self.assertEqual((self.two / "two.txt").read_text(), "edited\n")

    def test_shows_how_a_conflict_was_resolved(self):
        self.change_line(10, "ten from two", self.two)
        self.sh("git commit -qa --amend --no-edit", self.two)
        self.stack("restack", "two")
        self.move_main(10, "ten from main")
        self.assertIn("conflicts with", self.stack("restack", "two", code=1))
        self.write("base.txt", self.sh("git show origin/main:base.txt").replace("ten from main", "both tens") + "\n", self.two)
        self.sh("git add . && git rebase --continue", self.two)
        out = self.stack("restack", "two")
        self.assertIn("two\033[0m has different commits", out)
        self.assertEqual(self.sh("git log --format=%s main..three"), "add three\nadd two\nadd one")

        self.stack("review", "--changes", "two")
        revisions = (self.tmp / "reviews").read_text().split()[-1]
        shown = self.sh(f"git diff {revisions}")
        self.assertIn("+both tens", shown)
        self.assertNotIn("two.txt", shown, "unchanged files are left out")

    def test_explains_a_branch_without_an_mr(self):
        self.assertIn("No open MR of yours for", self.stack("check", code=1))


if __name__ == "__main__":
    unittest.main()
