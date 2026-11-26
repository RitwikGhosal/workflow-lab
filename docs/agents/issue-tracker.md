# Issue tracker: GitHub

Issues and specs live in GitHub Issues for `RitwikGhosal/workflow-lab`.
Use the `gh` CLI from this repo.

## Operations

- Before the first issue creation in a session, verify the target with
  `gh repo view --json nameWithOwner`.
- Create: `gh issue create --title "..." --body-file <path>`.
- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels`.
  Add label and state filters as needed.
- Comment: `gh issue comment <number> --body-file <path>`.
- Apply or remove labels: `gh issue edit <number> --add-label "..."`
  or `--remove-label "..."`.
- Close: post an explanatory comment, then `gh issue close <number>`.
  Comment separately so explanations also reach already-closed issues.

When a skill says “publish to the issue tracker”, create a GitHub issue.
When it says “fetch the relevant ticket”, read the GitHub issue.

## Relationships

Use native GitHub sub-issues for parent-child relationships and native
issue dependencies for blockers. Check the installed CLI's help for
supported commands; use the GitHub API when necessary.

If native relationships are unavailable, put `Part of #<parent>` and
`Blocked by: #<number>, ...` at the top of the child issue body.
A ticket is unblocked when all its blockers are closed.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Wayfinding

The map is one issue labelled `wayfinder:map`. Its body holds Notes,
Decisions-so-far, and Fog.

Link child tickets as sub-issues. If unavailable, list children in the
map's task list and add `Part of #<map>` to each child.
Use `wayfinder:<type>` labels: research, prototype, grilling, or task.

The frontier is the first open child in map order with no open blockers
and no assignee. Claim it with `gh issue edit <number> --add-assignee @me`.
Resolve it by commenting with the answer, closing the ticket, and adding
a brief finding and link to the map's Decisions-so-far.
