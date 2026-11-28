# Agent task scheduler

Run from the repository root with Python 3.9+ and an installed, authenticated
GitHub CLI (`gh auth login`). The account needs Issues read access to the parent,
its sub-issues and their dependencies. No Python packages are required.

```sh
python3 scripts/next_issue.py
python3 scripts/next_issue.py --json
python3 -m unittest discover -s test -p 'test_next_issue.py' -v
```

The scheduler reads the native sub-issues of `RitwikGhosal/workflow-lab#1` in
their returned order, across all pages. It skips closed issues, issues with any
assignee and issues without the exact `ready-for-agent` label. For each remaining
candidate it reads all native blocking dependencies and selects the first whose
blockers are all closed (including candidates with no blockers). Sub-issues in
other repositories use their own dependency endpoints. Issue numbers, titles
and creation times do not determine priority. Issue body references and task
lists are not used as relationships.

The native endpoints are documented by GitHub for
[sub-issues](https://docs.github.com/en/rest/issues/sub-issues#list-sub-issues)
and [blocking dependencies](https://docs.github.com/en/rest/issues/issue-dependencies#list-dependencies-an-issue-is-blocked-by).
Only `gh api --method GET` requests are issued. The scheduler does not claim,
assign, label, close or otherwise modify tickets.

Human output contains the selected issue number, title and URL. JSON output is
an object with `number`, `title` and `url`. For example (illustrative):

```text
#9: Task 9
https://github.com/RitwikGhosal/workflow-lab/issues/9
```

```json
{"number": 9, "title": "Task 9", "url": "https://github.com/RitwikGhosal/workflow-lab/issues/9"}
```

If no ticket is eligible, output is `No eligible tickets found.` or JSON `null`;
both exit with status 0. GitHub errors, authentication or permission failures,
malformed responses, a missing CLI and timeouts exit with status 1, emit a
diagnostic on stderr and leave stdout empty, including in JSON mode. A failed
dependency query aborts selection; it never means that a candidate has no
blockers and never causes a later candidate to be selected. Each paginated CLI
invocation has a 30-second timeout, and partial results from failed invocations
are discarded.

Selection is deterministic for the same ordered GitHub responses. Reads are
not an atomic snapshot: issue state, assignments, labels, dependencies or native
order can change during or after a run. Recheck before claiming work.

The focused standard-library tests mock the external GitHub CLI; they need no
network access or credentials and verify ordering, eligibility, blockers,
pagination, output formats and explicit failure handling.
