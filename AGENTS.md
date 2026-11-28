## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for `RitwikGhosal/workflow-lab`.
Before reading or publishing tickets, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels.
Before triaging issues, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`.
Before exploring the codebase, read `docs/agents/domain.md`.

## Context-efficient engineering

- Search for relevant symbols before reading entire source files.
- Read only necessary sections of large files.
- Reuse unchanged documentation already loaded in the current context.
- Prefer concise test summaries and targeted diffs; preserve detailed diagnostics for failures.
- Give independent review agents narrowly scoped context sufficient for their review.
- Persist important decisions in repository documentation.
- Use concise session handoffs covering decisions, changes, validation, and remaining work.

These practices must preserve all existing testing, review, and scientific correctness requirements.
