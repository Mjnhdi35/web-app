# Plan 0005: agent configuration against 30 known failures

Status: Approved by the owner, 2026-12-25 (revision 4). Executed item by item, with a Stop hook that holds the session until every item has a final status. The owner approved the list in section 5, including commits, a pull request without merge, and the GitHub settings.

**[U]** decided by the owner, **[P]** proposal from the agent.

## 1. Decisions

- [U] No helper agents; one agent takes one role per turn, each role its own skill (ADR 0009).
- [U] The named role is used; otherwise the agent chooses, and starts with `Role: <name>`.
- [U] The context hook asks the agent to read a file. Pasting content is proposed only if the agent ignores it.
- [U] `verify` fails on a skipped test.
- [U] Code scanning on; non-provider secret patterns if the plan allows, else gitleaks.
- [U] Order of work: A tests, C security, B CI, E instructions and roles, D GitHub and release, F human items. Stop only for an approval, a `verify` failure that cannot be fixed, or an irreversible action.
- [U] Each item is worked alone: criteria first, then the change, then a violating case; `Done` only with evidence.
- [U] Every blocking hook, rule or CI step is tried with a violating case on dummy data. No permission is loosened and no check turned off.

## 2. State before the work

| Item                                     | Found                             |
| ---------------------------------------- | --------------------------------- |
| `verify` with skipped tests              | Wrong: passed                     |
| Runtime command in `verify` skill        | Wrong: exit 1                     |
| Agent workflow ADR                       | Wrong: 0002 allowed helper agents |
| Attribution matching, hook and CI        | Wrong: differed                   |
| Lint on focused or swallowed cases       | Missing                           |
| Dangerous command and `.env` guard       | Missing beyond a few `.env` names |
| Licence and pull request checks          | Missing                           |
| Roles, context hook                      | Missing                           |
| Process and operations documents         | Missing                           |
| Frozen lockfile in CI, ruleset           | Present                           |
| Secret scanning and push protection      | Present                           |
| Code scanning, secret scan before commit | Missing                           |
| `docs/agent-errors.md`                   | Missing from the repository       |

## 3. The catalogue

**Done**: tried. **Unverified**: in place, not proven. **Owner**: waits for a decision.

| #   | Status     | Evidence                                                                                 | Missing                                                                                 |
| --- | ---------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Done       | Written in `process.md`                                                                  | The owner measures                                                                      |
| 2   | Unverified | Rule and role skills require criteria                                                    | Not tested that the agent follows it                                                    |
| 3   | Done       | Written in `process.md`, `workflow.md`                                                   | The owner asks why                                                                      |
| 4   | Done       | Written in `process.md`, `workflow.md`                                                   | The owner explains the diff                                                             |
| 5   | Done       | Skipped run exits 1; lint refuses `it.skip`; hook asks before an assertion is removed    | Hardcoded results: rule only                                                            |
| 6   | Done       | An outdated lockfile exits 1 with `--frozen-lockfile`                                    | The ask prompt was not seen                                                             |
| 7   | Done       | jscpd reports a copied file, exit 0; none in the repository                              | CI step not seen; tests ignored                                                         |
| 8   | Done       | Comment-only catch and empty `.catch` fail lint                                          | A catch returning a default passes                                                      |
| 9   | Done       | 25 security tests; CodeQL run succeeded with no open alert                               | Non-provider patterns stayed disabled; four lower findings of the earlier review remain |
| 10  | Done       | A package file loads only when its package is read                                       | Rules load in every session                                                             |
| 11  | Unverified | Rule in `workflow.md`                                                                    | Not tested                                                                              |
| 12  | Done       | A rule file over 200 lines fails a test                                                  | None                                                                                    |
| 13  | Unverified | Rule in `workflow.md`                                                                    | Cannot be forced                                                                        |
| 14  | Unverified | `staff` and `reviewer` limits                                                            | Behaviour not tested                                                                    |
| 15  | Unverified | Rule in `workflow.md`                                                                    | Rule only                                                                               |
| 16  | Unverified | Rules in `workflow.md`, `code.md`                                                        | Rule only                                                                               |
| 17  | Done       | Rule; hook asks on an upload in a unit test                                              | Prompt not seen live; a script gets past                                                |
| 18  | Done       | Connectors listed and four proposed for removal in `process.md`                          | The owner turns them off                                                                |
| 19  | Done       | gitleaks refused dummy secrets and a commit in a scratch repository; `.env` read refused | CI step not seen on GitHub                                                              |
| 20  | Done       | Hook refused a live command holding destructive SQL; 60 guard tests                      | Scripts and aliases get past; no sandbox on Windows                                     |
| 21  | Done       | 450 changed lines give a warning                                                         | Not seen on GitHub                                                                      |
| 22  | Owner      | Ruleset requires a pull request and both checks                                          | Required review would block the only maintainer; proposal: keep 0                       |
| 23  | Unverified | Release and rollback in `operations.md`                                                  | No staging; rollback not tried                                                          |
| 24  | Unverified | Database table in `operations.md`                                                        | No production to check                                                                  |
| 25  | Unverified | Restore into a new database matched                                                      | No off-machine backup                                                                   |
| 26  | Done       | ADR 0009 and 0010; package files updated                                                 | None                                                                                    |
| 27  | Done       | Written in `process.md`                                                                  | The owner sets the budget                                                               |
| 28  | Done       | Reminder, read, load and record seen live                                                | Searching before reading cannot be forced                                               |
| 29  | Done       | Written in `process.md`                                                                  | The owner notes their edits                                                             |
| 30  | Done       | GPL refused in a unit test; the real tree passes                                         | None                                                                                    |

Also done: `verify` runs as its skill writes it (200, 401, 404), and two requests per role without naming it chose the expected role 14 of 14 times (one run each; the `Role:` line was not checked).

## 4. Not verified

- The CI steps have not run on GitHub.
- Skill evals: `verify` was edited and its evals were not run; the role skills have none.

## 5. Waiting for the owner

1. `docs/agent-errors.md` is not in the repository.
2. A required review in the ruleset (proposal: no).
3. Dropping the database `restore_check`: the guard refuses it, so the owner runs it.

## Appendix: earlier decisions, in the owner's words

The words for ADR 0009 are in that file.
