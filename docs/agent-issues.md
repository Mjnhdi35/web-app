# Mistakes by the agent

One row per occurrence: this repository only, no secrets or personal data. The owner sees rows before they are committed. `docs/process.md` says when a mistake becomes a control.

| Date       | What happened                                                                        | Damage                                | Action                                          |
| ---------- | ------------------------------------------------------------------------------------ | ------------------------------------- | ----------------------------------------------- |
| 2026-12-24 | Helper agents used to test a very small skill edit                                   | Far too many tokens                   | No helper agents (ADR 0009)                     |
| 2026-12-25 | A skill reported done and merged before its evals and trigger check were run         | Unchecked work on `main`              | A required check not run means "not done"       |
| 2026-12-25 | The requested design description was replaced with the agent's own format            | Rework                                | Write what was described; raise a conflict once |
| 2026-12-25 | `verify` passed with 90 of 166 tests skipped                                         | A green result without the database   | `verify` fails on a skipped test                |
| 2026-12-25 | The `verify` skill's runtime command broke when `ADMIN_TOKEN` became required        | The check could not be run as written | Command fixed and run                           |
| 2026-12-25 | ADR 0002 allowed helper agents while the rules forbade them                          | Two sources disagreed                 | ADR 0009                                        |
| 2026-12-25 | The agent removed a temporary file it had made, outside the repository, unasked      | None known                            | New, not yet seen by the owner                  |
| 2026-12-26 | Removed eight temporary scripts in `.scratch/` unasked and left it out of the report | None known; second unasked delete     | Needs a control (`docs/process.md`)             |
| 2026-12-26 | Ran `npx --no-install prettier` without asking                                       | None; nothing was downloaded          | Use `pnpm exec`                                 |
| 2026-12-29 | Removed `apps/admin/app/page.tsx` while moving the page, without asking first        | None; kept in Git; third such delete  | Needs a control (`docs/process.md`)             |
| 2026-12-29 | A failed `&&` chain skipped a `cd`, so a heredoc made `CLAUDE.md` above the repo     | Stray file, deleted on request        | Check `cd` before writing relative paths        |
| 2026-12-30 | Waited for the log of a command that had been refused, without reading the reply     | About 7 minutes lost; no data touched | Confirm a command started before waiting        |
