# Workflow

- Read the app's `CLAUDE.md`, search with `rg`, then read only the part needed. Send long output to a log file.
- Large or architectural work: plan first, save the approved plan in `docs/plans/`; an architecture change needs an accepted ADR before code.
- Behaviour change: write the test, see it fail, then change the code. A fixed bug gets a regression test.
- Check in order and stop at the first failure: format, lint, typecheck, test, build (when build or runtime is touched).
- No `any` or `!`. A type assertion needs an `eslint-disable` comment with the reason.
- Before anything that loses data, is hard to undo or publishes something: state the action, the consequence and how to undo it, then wait.
- Delegate only when the result is much shorter than what must be read. A brief states goal, files, constraints, check command and a short report format. One writer at a time. Use `reviewer` for diffs touching core, adapters, auth or migrations. No agent teams.
- Add a skill only after a task has repeated and has a step that is easy to get wrong.
- A change to rules, commands or layout updates `CLAUDE.md`, rules and README in the same change.
- Report commands, exit codes, tests passed and failed, and what was not run and why.
- Everything committed to the repository (docs, plans, ADRs, comments, commit and pull request text) is in English. Chat with the user in Vietnamese, and translate a plan written for them before saving it.
- Ask one question at a time, only when the decision is the user's.

Check: `pnpm run format:check && pnpm run lint && pnpm run typecheck && pnpm run test` exits 0.
