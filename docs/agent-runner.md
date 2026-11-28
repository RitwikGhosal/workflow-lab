# One-issue development runner

Run from the original repository checkout using Python 3.9+ on Linux/macOS,
Git, an authenticated GitHub CLI, and an installed, authenticated Codex CLI.
The installed Matt Pocock implementation, TDD and code-review skills must be
available to the child session. No Python packages are required.

```sh
python3 scripts/run_agent.py --dry-run
# Only when you intend to launch implementation:
python3 scripts/run_agent.py --execute

PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s test -p 'test_*.py' -v
```

Exactly one mode is required. `--dry-run` reads GitHub using
[scripts/next_issue.py](../scripts/next_issue.py) and `gh issue view` for both the
selected issue and its parent specification, checks
local Git state and queries GitHub's main ref with `git ls-remote`. It prints
the planned paths, commands and complete implementation prompt. It creates no
files, lock, branch, worktree or Codex session and makes no GitHub changes.
Dry-run still requires GitHub access. An ineligible checkout prints the plan
with a placeholder base SHA and an `Execute blocked` explanation, exiting 1.
In particular, uncommitted runner changes correctly block execution.

Execute mode selects one issue using the [scheduler's eligibility rules](agent-scheduler.md).
Before creating a worktree or launching Codex, the runner fetches the selected
issue and the scheduler's parent specification (#1), including titles, bodies,
URLs, labels and comments. It validates snapshot identity and required fields;
a failed or invalid fetch stops without retry or launching a child. The parent
number comes from the scheduler so selection and specification stay aligned.
It rejects cross-repository selections because this runner implements work only
in `RitwikGhosal/workflow-lab`. The original checkout must be on `main`, clean
including untracked files, with `origin` pointing to that GitHub repository.
Local main must exactly equal GitHub main: ahead, behind and diverged states
all stop. No fetch, pull, reset or automatic synchronization is performed.
The script can be invoked from another directory; its source checkout remains
the original repository containing the script.

Each execution uses a UTC timestamp and random suffix:

- Branch: `agent/issue-<number>-<run-id>`.
- Worktree: `~/workflow-worktrees/workflow-lab-issue-<number>-<run-id>/`.
- Artifacts: `~/workflow-agent-logs/workflow-lab/<run-id>/`, containing
  `execution.log`, `prompt.txt` and, after a completed session, `handoff.md`.

A nonblocking local advisory lock at `~/workflow-worktrees/.run-agent.lock`
prevents simultaneous execute runs using this home directory. It is released
when the runner exits; its file remains. It does not coordinate other machines,
home directories or manually started agents. Scheduler reads are not atomic
with GitHub changes, and the runner does not claim or modify the issue.
An empty selection exits 0 without launching Codex; execute mode retains its log.

The runner prints stage progress and streams combined child stdout/stderr to
both the terminal and `execution.log`. Artifacts may include private issue and
source text. The run directory is private to the user. Worktrees and log paths
must resolve outside the source checkout. The calling environment must permit
these paths; a permission denial stops the runner rather than escalating.

The child starts with a fresh `codex exec`, receives both issue snapshots
through a saved prompt on stdin, and uses `--sandbox workspace-write`. Approval
policy is `never` and sandbox network access is disabled: operations requiring
more permission must stop. The linked worktree's shared Git metadata directory
is explicitly added as writable so local commits can work; the runner checks
main again after completion. This is not isolation from malicious Git operations.
Existing configured sandbox, tool and service policies still apply; the runner
never disables safety checks or uses bypass flags.

The prompt directs Codex to follow repository guidance and the implementation,
TDD and independent Standards/Spec review skills against the pinned main SHA.
It authorizes the independent reviewers, requires the applicable checks and a
single local implementation commit, and asks for a concise evidence handoff.
The supplied snapshots satisfy the implementation and review skills' ticket-fetching
and spec-source requirements, including repository issue-tracker guidance. The
child must pass both snapshots and the same instructions to each review agent;
all must use them instead of fetching GitHub issues again. Parent requirements
provide context for the selected issue, not authorization to implement other
tickets. If context is insufficient, the child must stop and report what is
missing. Snapshots reflect GitHub at fetch time and are not refreshed during a run.
Missing skills, unresolved clarifications, unexpected failures or denied
permissions must be reported rather than bypassed. An expected failing test in
a TDD red phase is part of implementation, not a runner retry.

After Codex exits successfully and writes a handoff, the runner checks that the
feature branch is unchanged, its worktree is clean, exactly one new non-merge
commit directly follows the pinned base, the commit has changes, `git diff
--check` passes, and main remains clean and equal to both the base and GitHub.
These are structural checks: the runner does not independently establish that
tests or reviews passed. The human must inspect the diff, logs, tests and both
review reports before approving. A verified commit always ends with
`STOP: human approval required`; there is no approval input or automatic next step.

Failures exit 1; interruption exits 130. There are no automatic retries. Failed
and successful worktrees, branches and logs remain for inspection. The runner
does not merge, push, create PRs, close issues or delete worktrees. It does not
resume a failed session. Inspect retained artifacts before deciding manually
whether to repair the work, run a new session or clean up.

The focused CLI tests mock external subprocesses and use temporary directories
for artifacts and locking. They cover read-only preview, execution safety
arguments, one-session behavior, checkout and commit validation, concurrent
execution, error propagation and retained failure artifacts. Regression tests
cover both snapshots in dry-run and saved prompts, fetches before launch,
offline instructions for the child and reviewers, and failed or invalid parent
fetches stopping before worktree creation. They never launch
Codex or implement a real issue.
