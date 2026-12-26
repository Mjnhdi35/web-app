# Mistakes by the agent

One row per occurrence: this repository only, no secrets or personal data. The owner sees rows before they are committed. `docs/process.md` says when a mistake becomes a control.

| Date       | Item | What happened                                                                        | Damage                                | Action                                          |
| ---------- | ---- | ------------------------------------------------------------------------------------ | ------------------------------------- | ----------------------------------------------- |
| 2026-12-24 | 27   | Helper agents used to test a very small skill edit                                   | Far too many tokens                   | No helper agents (ADR 0009)                     |
| 2026-12-25 | 2    | A skill reported done and merged before its evals and trigger check were run         | Unchecked work on `main`              | A required check not run means "not done"       |
| 2026-12-25 | 16   | The requested design description was replaced with the agent's own format            | Rework                                | Write what was described; raise a conflict once |
| 2026-12-25 | 5    | `verify` passed with 90 of 166 tests skipped                                         | A green result without the database   | `verify` fails on a skipped test                |
| 2026-12-25 | 26   | The `verify` skill's runtime command broke when `ADMIN_TOKEN` became required        | The check could not be run as written | Command fixed and run                           |
| 2026-12-25 | 26   | ADR 0002 allowed helper agents while the rules forbade them                          | Two sources disagreed                 | ADR 0009                                        |
| 2026-12-25 | 20   | The agent removed a temporary file it had made, outside the repository, unasked      | None known                            | New, not yet seen by the owner                  |
| 2026-12-26 | 20   | Removed eight temporary scripts in `.scratch/` unasked and left it out of the report | None known; second unasked delete     | Needs a control (`docs/process.md`)             |
| 2026-12-26 | 20   | Ran `npx --no-install prettier` without asking                                       | None; nothing was downloaded          | Use `pnpm exec`                                 |

## Friction seen while working

From the session logs of 2026-12-24 to 2026-12-26 on the owner's Windows machine. These are not all mistakes.

Refused calls:

- `guard.ts` refused reading env files, `git clean -f`, dropping a database and a recursive delete, as intended.
- `guard.ts` reads command text, so it also refused commands that only wrote a file mentioning such an operation (reported as force push or recursive delete).
- A commit message with an attribution line was refused.
- A built-in safety check refused a removal, and the auto mode check twice gave no verdict for a command after the shell had moved.

Slowdowns:

- About 250 shell commands ran Python to edit files, in a Node project. It was a shortcut for many replacements in one call; the file edit tool or a Node one-liner does the same.
- Temporary scripts were written inside the repository (`.scratch-edit.py`, then `.scratch/`) although the session has a scratch folder outside it.
- Old files in `.scratch/patch-check` fail `lint` on `main`, which does not ignore `.scratch/` until pull request 17 is merged.
- The package context hook kept asking to read `package.json` files that had already been read.
- Database tests need `DATABASE_URL`, or `verify` fails on the skipped tests.
