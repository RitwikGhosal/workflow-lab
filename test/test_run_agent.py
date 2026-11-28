"""Runner CLI behavior with real temporary files and mocked external processes."""

import contextlib
import fcntl
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

from scripts import run_agent


BASE = "a" * 40
HEAD = "b" * 40
ISSUE = {"number": 8, "title": "Selected task", "body": "Implement the selected behavior.",
         "url": "https://github.com/RitwikGhosal/workflow-lab/issues/8",
         "labels": [], "comments": []}
SPEC = {"number": 1, "title": "Parent specification", "body": "Scientific requirements.",
        "url": "https://github.com/RitwikGhosal/workflow-lab/issues/1",
        "labels": [], "comments": [{"body": "Preserve the scientific constraints."}]}


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "repo"
        self.root.mkdir()
        self.home = Path(self.temp.name) / "home"
        self.home.mkdir()
        self.commands = []
        self.launched = False
        self.issue = ISSUE
        self.spec = SPEC
        self.dirty = False
        self.remote = BASE
        self.source_branch = "main"
        self.origin = "https://github.com/RitwikGhosal/workflow-lab.git"
        self.codex_exit = 0
        self.result_parents = f"{HEAD} {BASE}"
        self.result_branch = None
        self.result_dirty = False
        self.diff_names = "src/behavior.ts"
        self.main_after = BASE
        self.fail_command = None
        self.handoff = True

    def external(self, command, **kwargs):
        self.commands.append(command)
        self.assertTrue(kwargs["check"])
        self.assertEqual(kwargs["timeout"], 60)
        if self.fail_command and self.fail_command(command):
            raise subprocess.CalledProcessError(1, command, stderr="permission denied")
        if command[0] == run_agent.sys.executable:
            value = json.dumps(None if self.issue is None else {
                key: self.issue[key] for key in ("number", "title", "url")})
        elif command[:3] == ["gh", "issue", "view"]:
            value = json.dumps(self.spec if command[3] == SPEC["url"] else self.issue)
        elif command[0] == "git":
            args = command[1:]
            in_worktree = Path(kwargs["cwd"]) != self.root
            if args == ["rev-parse", "--show-toplevel"]:
                value = str(self.root)
            elif args == ["symbolic-ref", "--short", "HEAD"]:
                value = (self.result_branch or self.branch) if in_worktree else self.source_branch
            elif args[:1] == ["status"]:
                value = "?? dirty.txt" if (self.result_dirty if in_worktree else self.dirty) else ""
            elif args == ["remote", "get-url", "origin"]:
                value = self.origin
            elif args == ["rev-parse", "refs/heads/main"]:
                value = self.main_after if self.launched else BASE
            elif args[:1] == ["ls-remote"]:
                value = f"{self.remote}\trefs/heads/main"
            elif args == ["rev-parse", "--path-format=absolute", "--git-common-dir"]:
                value = str(self.root / ".git")
            elif args[:2] == ["worktree", "add"]:
                self.branch = args[3]
                self.worktree = Path(args[4])
                self.worktree.mkdir()
                value = "Created worktree"
            elif args == ["rev-parse", "HEAD"]:
                value = HEAD
            elif args[:1] == ["rev-list"]:
                value = self.result_parents
            elif args[:2] == ["diff", "--name-only"]:
                value = self.diff_names
            elif args[:2] == ["diff", "--check"]:
                value = ""
            elif args[:1] == ["show"]:
                value = f"{HEAD} Implement selected task\n src/behavior.ts | 2 ++"
            else:
                self.fail(f"Unexpected git command: {command}")
        else:
            self.fail(f"Unexpected subprocess: {command}")
        return subprocess.CompletedProcess(command, 0, value, "")

    def child(self, command, **kwargs):
        self.assertEqual([c[3] for c in self.commands[self.command_start:]
                          if c[:3] == ["gh", "issue", "view"]],
                         [ISSUE["url"], SPEC["url"]])
        self.launched = True
        self.child_command = command
        self.prompt = kwargs["stdin"].read()
        self.assertEqual(command[:4], ["codex", "exec", "--sandbox", "workspace-write"])
        self.assertIn('approval_policy="never"', command)
        self.assertIn("sandbox_workspace_write.network_access=false", command)
        self.assertIn("sandbox_workspace_write.writable_roots=[]", command)
        self.assertEqual(command[command.index("--cd") + 1], str(self.worktree))
        self.assertEqual(command[command.index("--add-dir") + 1], str(self.root / ".git"))
        self.assertNotIn("resume", command)
        self.assertNotIn("--dangerously-bypass-approvals-and-sandbox", command)
        if self.handoff:
            Path(command[command.index("--output-last-message") + 1]).write_text("Tests and reviews passed")
        return Mock(stdout=iter(["Codex progress\n"]), wait=Mock(return_value=self.codex_exit))

    def run_cli(self, *args):
        self.command_start = len(self.commands)
        output = io.StringIO()
        with patch.object(run_agent, "REPO_ROOT", self.root), \
                patch.object(Path, "home", return_value=self.home), \
                patch("subprocess.run", side_effect=self.external), \
                patch("subprocess.Popen", side_effect=self.child) as child, \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            code = run_agent.main(list(args))
        self.child_calls = child.call_count
        return code, output.getvalue()

    def logs(self):
        return list((self.home / "workflow-agent-logs").rglob("execution.log"))

    def test_dry_run_shows_plan_prompt_and_performs_only_reads(self):
        code, output = self.run_cli("--dry-run")
        self.assertEqual(code, 0, output)
        self.assertIn("Selected #8", output)
        self.assertIn("git worktree add -b agent/issue-8-", output)
        self.assertIn("codex exec --sandbox workspace-write", output)
        self.assertIn("mattpocock-skills:tdd", output)
        self.assertIn("mattpocock-skills:code-review", output)
        self.assertIn("fresh Standards and Spec reviewers", output)
        self.assertIn(BASE, output)
        self.assertEqual(self.child_calls, 0)
        self.assertEqual(list(self.home.iterdir()), [])
        self.assertFalse(any(c[:3] == ["git", "worktree", "add"] for c in self.commands))

    def test_execute_runs_once_streams_and_preserves_artifacts_for_approval(self):
        code, output = self.run_cli("--execute")
        self.assertEqual(code, 0, output)
        self.assertEqual(self.child_calls, 1)
        self.assertIn("Codex progress", output)
        self.assertIn("Commit verified: " + HEAD, output)
        self.assertIn("STOP: human approval required", output)
        self.assertTrue(self.worktree.is_dir())
        log = self.logs()[0]
        self.assertIn("Codex progress", log.read_text())
        self.assertIn("Commit verified", log.read_text())
        self.assertIn(ISSUE["body"], (log.parent / "prompt.txt").read_text())
        self.assertTrue((log.parent / "handoff.md").is_file())
        self.assertEqual(list(self.root.iterdir()), [])
        forbidden = {"push", "merge", "fetch", "reset", "clean", "remove", "close", "edit"}
        self.assertFalse(any(forbidden.intersection(c[1:]) for c in self.commands))
        self.assertEqual(sum(c[0] == run_agent.sys.executable for c in self.commands), 1)

    def test_supplied_snapshots_replace_child_and_review_ticket_fetches(self):
        for mode in ("--dry-run", "--execute"):
            with self.subTest(mode=mode):
                self.commands = []
                code, output = self.run_cli(mode)
                self.assertEqual(code, 0, output)
                prompt = self.prompt if mode == "--execute" else output
                for snapshot in (ISSUE, SPEC):
                    self.assertIn(json.dumps(snapshot, ensure_ascii=False, indent=2), prompt)
                self.assertIn("satisfy the ticket-fetching requirements", prompt)
                self.assertIn("Do not fetch GitHub issues again", prompt)
                self.assertIn("Pass both snapshots and these instructions to each review agent", prompt)
                reads = [c[3] for c in self.commands if c[:3] == ["gh", "issue", "view"]]
                self.assertEqual(reads, [ISSUE["url"], SPEC["url"]])

    def test_parent_fetch_failure_stops_before_worktree_or_child_without_retry(self):
        self.fail_command = lambda c: c[:4] == ["gh", "issue", "view", SPEC["url"]]
        code, output = self.run_cli("--execute")
        self.assertEqual(code, 1, output)
        self.assertEqual(sum(bool(self.fail_command(c)) for c in self.commands), 1)
        self.assertEqual(self.child_calls, 0)
        self.assertFalse(any(c[:3] == ["git", "worktree", "add"] for c in self.commands))
        self.assertIn("permission denied", self.logs()[0].read_text())

    def test_invalid_parent_snapshot_is_rejected_before_launch(self):
        for snapshot in ({**SPEC, "number": 2}, {**SPEC, "url": ISSUE["url"]},
                         {**SPEC, "body": None}, {**SPEC, "comments": None}):
            with self.subTest(snapshot=snapshot):
                self.spec = snapshot
                code, output = self.run_cli("--execute")
                self.assertEqual(code, 1, output)
                self.assertEqual(self.child_calls, 0)
                self.assertFalse(any(c[:3] == ["git", "worktree", "add"] for c in self.commands))

    def test_empty_selection_does_not_launch_or_create_a_worktree(self):
        self.issue = None
        code, output = self.run_cli("--execute")
        self.assertEqual(code, 0, output)
        self.assertIn("Nothing launched", output)
        self.assertEqual(self.child_calls, 0)
        self.assertFalse(any(c[0] == "git" for c in self.commands))

    def test_dirty_dry_run_still_shows_plan_but_creates_nothing(self):
        self.dirty = True
        code, output = self.run_cli("--dry-run")
        self.assertEqual(code, 1)
        self.assertIn("Execute blocked: main is dirty", output)
        self.assertIn("codex exec", output)
        self.assertEqual(list(self.home.iterdir()), [])
        self.assertEqual(self.child_calls, 0)

    def test_preflight_refuses_dirty_unsynchronized_wrong_branch_or_origin(self):
        for name, value in [("dirty", True), ("remote", HEAD),
                            ("source_branch", "feature/other"), ("origin", "https://example.org/repo")]:
            with self.subTest(name=name):
                old = getattr(self, name)
                setattr(self, name, value)
                code, output = self.run_cli("--execute")
                self.assertEqual(code, 1, output)
                self.assertEqual(self.child_calls, 0)
                self.assertFalse(any(c[:3] == ["git", "worktree", "add"] for c in self.commands))
                setattr(self, name, old)

    def test_concurrent_execution_is_rejected_before_selection(self):
        worktrees = self.home / "workflow-worktrees"
        worktrees.mkdir()
        with (worktrees / ".run-agent.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            code, output = self.run_cli("--execute")
        self.assertEqual(code, 1)
        self.assertIn("Another runner is active", output)
        self.assertEqual(self.commands, [])
        self.assertEqual(self.child_calls, 0)

    def test_command_failures_stop_without_retry_and_are_logged(self):
        for failing in ["selection", "remote", "worktree"]:
            with self.subTest(failing=failing):
                self.commands = []
                self.fail_command = lambda c: (
                    (failing == "selection" and c[0] == run_agent.sys.executable)
                    or (failing == "remote" and c[:2] == ["git", "ls-remote"])
                    or (failing == "worktree" and c[:3] == ["git", "worktree", "add"]))
                code, output = self.run_cli("--execute")
                self.assertEqual(code, 1)
                self.assertIn("permission denied", output)
                self.assertEqual(sum(bool(self.fail_command(c)) for c in self.commands), 1)
                self.assertEqual(self.child_calls, 0)
        self.assertTrue(all("permission denied" in log.read_text() for log in self.logs()))

    def test_child_failure_is_not_retried_or_verified_and_keeps_worktree(self):
        self.codex_exit = 7
        code, output = self.run_cli("--execute")
        self.assertEqual(code, 1)
        self.assertIn("Codex exited with status 7", output)
        self.assertEqual(self.child_calls, 1)
        self.assertTrue(self.worktree.is_dir())
        self.assertNotIn("Commit verified", output)

    def test_invalid_commit_results_fail_verification(self):
        cases = [("result_parents", f"{BASE} {'c' * 40}"),  # no new commit
                 ("result_parents", f"{HEAD} {'c' * 40}"),  # multiple or unrelated commits
                 ("result_parents", f"{HEAD} {BASE} {'c' * 40}"),  # merge
                 ("result_dirty", True), ("result_branch", "other"),
                 ("diff_names", ""), ("main_after", HEAD), ("handoff", False)]
        for name, value in cases:
            with self.subTest(name=name):
                self.launched = False
                old = getattr(self, name)
                setattr(self, name, value)
                code, output = self.run_cli("--execute")
                self.assertEqual(code, 1, output)
                self.assertNotIn("Commit verified", output)
                self.assertEqual(self.child_calls, 1)
                self.assertTrue(self.worktree.is_dir())
                setattr(self, name, old)

    def test_other_repository_selection_is_rejected(self):
        self.issue = {**ISSUE, "url": "https://github.com/example/other/issues/8"}
        code, output = self.run_cli("--execute")
        self.assertEqual(code, 1)
        self.assertIn("different repository", output)
        self.assertEqual(self.child_calls, 0)

    def test_explicit_exclusive_mode_is_required(self):
        for args in [(), ("--execute", "--dry-run")]:
            with self.subTest(args=args), self.assertRaises(SystemExit) as error:
                self.run_cli(*args)
            self.assertEqual(error.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
