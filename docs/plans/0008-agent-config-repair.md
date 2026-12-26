# Plan 0008: repair the agent configuration change

Status: Approved by the owner, 2026-12-27.

## Goal

The owner asked for a plan because updating `.claude/` went wrong. Earlier the owner set the aim: the agent asks less and can work up to a pull request, and the dangerous blocks stay.

Out of scope: any change to the product code, a sandbox (not decided, `docs/process.md`), and connector settings.

## What happened

| Fact                                                                                              | Source                                   |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Pull request 17 changes the rules, but the settings and guard changes are only a patch file in it | `docs/agent-permissions.patch` on branch |
| The patch is about 950 lines and had to be applied by hand                                        | pull request 17                          |
| It was never applied; a helper script for it has no commit or push to show                        | reflog of `chore/agent-permissions`      |
| Merged as it is, the rules would allow what the settings and guard still stop                     | `workflow.md` in pull request 17         |
| The agent does not apply a change that loosens its own permissions                                | owner sessions, 2026-12-26               |
| The agent removed temporary files without asking, a second time                                   | `docs/agent-issues.md`                   |
| The package context hook repeats its request for files already read                               | seen 2026-12-26; cause not confirmed     |

Cause (the agent's reading): one large change mixed stricter and looser rules, so none of it could land without the owner doing the riskiest part by hand.

## Approach (proposal)

Separate by direction. Stricter changes and fixes are written by the agent. Looser changes are a few lines the owner types. No patch files.

## Tasks

Each is its own branch and pull request from `main`, in this order. Undo for each: revert its squash commit.

| #   | Task                                                                                                                                                                                                                               | Who                      | Done when                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Close pull request 17 without merging. Keep its branch as the source for tasks 2 and 3. Undo: reopen it.                                                                                                                           | Owner approves           | `gh pr view 17` shows `CLOSED`                                                                                                      |
| 2   | Ignore `.scratch/` in Git and lint. Rule: temporary files go in the session's folder outside the repository. Add the rows in `docs/agent-issues.md`.                                                                               | Agent, owner approves    | `pnpm run verify` exits 0 with a file in `.scratch/`; `git status` does not list it                                                 |
| 3   | Stricter guard: ask on a delete that is chained or wrapped, on `gh pr merge`, on a push to `main` and on editing `.claude/` or a `CLAUDE.md`; refuse `commit --no-verify`. Take only these parts from the patch, with their tests. | Agent, owner approves    | New tests fail before and pass after; `rm notes.txt` moves from "leaves alone" to "asks", which the owner approves as a test change |
| 4   | Fix the repeated request of the context hook. First reproduce it in a test.                                                                                                                                                        | Agent, owner approves    | The test fails before and passes after                                                                                              |
| 5   | Looser settings: an `allow` list in `.claude/settings.json` for `pnpm run verify`, `lint`, `typecheck`, `test`, `build`, `git status`, `diff`, `log`, `add`, `commit`, `gh pr view`, `gh pr checks`, with the matching rule text.  | Owner edits the settings | In a new session these run without a prompt, and `rm x`, `gh pr merge` and a push to `main` still ask                               |

No ADR and no migration. Every change to `.claude/` or a `CLAUDE.md` needs the owner's approval.

## Left out on purpose

- Deleting in `.scratch/` or a merged branch without a prompt, and pushing without one. The owner asked for these on 2026-12-26. They need the guard to judge paths and repository state, which was most of the patch. With temporary files outside the repository the first is rarely needed. Bring them back later only if the prompts still bother.
- Making a recursive delete ask instead of refuse (open task in `docs/process.md`) and narrowing the false refusals on text that only mentions a command. Both loosen the guard, so they are the owner's edits.

## Not verified

- How many prompts the list in task 5 removes. The session's permission mode also decides.
- Whether the owner's incident is the one in the table above.
