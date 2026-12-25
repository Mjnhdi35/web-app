# Workflow

- Read the app's `CLAUDE.md`, search with `rg`, then read only the part needed. Send long output to a log file.
- Large or architectural work: plan first, save the approved plan in `docs/plans/`; an architecture change needs an accepted ADR before code.
- Behaviour change: write the test, see it fail, then change the code. A fixed bug gets a regression test.
- While working, run only the test file for the code being changed.
- Before reporting work as done, run `pnpm run verify` once (format, lint, typecheck, test, build, smoke; stops at the first failure). A Stop hook asks for it when code changed. The `verify` skill covers failures, stale results and the runtime check.
- Do not read whole logs. On failure use the lines `verify` prints, then search `.logs/<step>.log` with `rg`.
- Passing checks are not proof of behaviour. When runtime behaviour changed, start the program, call a success and a failure case, and report the responses and stderr.
- CI runs static checks, tests and the build; it does not start the app.
- Never run a command that deletes a file or folder without the user's approval for it, including temporary files you made. Name the files and ask first.
- No `any` or `!`. A type assertion needs an `eslint-disable` comment with the reason.
- Before anything that loses data, is hard to undo or publishes something: state the action, the consequence and how to undo it, then wait.
- No subagents and no agent teams: each costs many tokens. `.claude/settings.json` denies the `Agent` tool; do the work in the main session.
- Add a skill only after a task has repeated and has a step that is easy to get wrong.
- A change to rules, commands or layout updates `CLAUDE.md`, rules and README in the same change.
- Report commands, exit codes, tests passed and failed, and what was not run and why.
- Everything committed to the repository (docs, plans, ADRs, comments, commit and pull request text) is in English. Chat with the user in Vietnamese, and translate a plan written for them before saving it.
- Ask one question at a time, only when the decision is the user's.

Check: `pnpm run verify` exits 0.
