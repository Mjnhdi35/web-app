# 0009. Simplify the agent configuration

- Status: Approved by the owner, 2026-12-27; roles kept, at the owner's correction
- Date: 2026-12-27
- Replaces tasks 3 to 5 of plan 0008

## Goal

The owner asked for less configuration, for Claude to do the work when the owner cannot be at the machine, with proof that it was done right, and for every code change to say what the code does and how it was checked.

## Scope

In: the context hook, the skill evals, repeated rule text, open pull requests 18 to 21, the report format.

Out: the guard, the Stop hook, the attribution hook, the permission lists, CI and the GitHub ruleset. They stay as on `main`, so no step needs the owner to edit a file by hand.

## How the work is done

- Claude edits and runs in the session; it commits, pushes and opens pull requests only when asked or approved. The owner approves from any device.
- Claude merges only when a message from the owner names the pull request to merge.
- Before a file is removed, Claude lists it and waits for a yes.
- One task, one branch from an up-to-date `main`, one pull request. A task starts after the one before it is merged.
- Undo: revert the squash commit of that task.

## Tasks

| #   | Task                                                                                                          | Done when                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Merge pull requests 18 and 19                                                                                 | Both show merged; `pnpm run verify` exits 0 on the new `main`                                                                |
| 2   | Close pull requests 20 and 21 without merging, keep the branches                                              | `gh pr list` shows neither; both branches are still on GitHub                                                                |
| 3   | ADR 0012: no context hook. It supersedes that part of ADR 0009                                                | The ADR quotes the owner; status Accepted after the owner says so                                                            |
| 4   | Remove the context hook, its script, its test and its entries in `settings.json`; add one line to `CLAUDE.md` | `rg package-context .claude scripts CLAUDE.md` finds nothing; `verify` exits 0; reading a package file loads its `CLAUDE.md` |
| 5   | Remove the skill evals; the seven role skills stay                                                            | `verify` exits 0; `.claude/skills` holds the seven roles, `verify`, `typescript`, `node-runtime`                             |
| 6   | Shorten `workflow.md`, drop the `prevents` comments, add the report format below                              | Every sentence about approval, deleting, untrusted content and tests is still there, shown in the pull request               |

Task 4 removes the tests of the hook together with it. No other test changes. The pull request states the test count before and after.

## Report format (proposal for task 6)

Every change to code is reported with:

1. **What it does:** for each changed part, the input, the output and the refused cases, in plain words.
2. **How it was checked:**

| Check                  | Report                                  |
| ---------------------- | --------------------------------------- |
| Format, lint, types    | command and exit code                   |
| Tests                  | new tests, seen failing first, counts   |
| Build and smoke        | exit code                               |
| Running program        | one success and one refused call, as is |
| CI on the pull request | result for the last commit              |
| Not checked            | what and why                            |

## Approvals needed

- This plan.
- The list of files before tasks 4 and 5.
- ADR 0012.
- Each merge.

## Risks

- Without the hook, a package's `CLAUDE.md` is missed when its code is read only through the shell. The line added in task 4 covers it by instruction, not by force.
- Guard false refusals stay. Claude reports each one and does not work around it.

## Also to commit

`docs/research/0002-permission-prompts.md` goes with task 3.
