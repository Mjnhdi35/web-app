# How we work

Numbers in brackets are items of the error catalogue.

## What only a person can do

Configuration cannot block these.

| Item    | The owner                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------- |
| [1]     | Notes, monthly, the time from branch to merge and the number of bugs found after merge            |
| [3] [4] | Merges only what they can explain. The agent names the parts to read carefully                    |
| [27]    | Sets a token budget and picks the model by difficulty: a small model for small, well-defined work |
| [29]    | Keeps the specification, the decisions (ADRs) and notes what they changed by hand                 |
| [11]    | Gives the goal, scope and criteria with the request                                               |
| [13]    | Starts a new session for a new task                                                               |
| [20]    | Reads a permission prompt before allowing it                                                      |

## Open tasks for the owner

- Make `scripts/guard.ts` ask before a recursive delete instead of refusing it, and move the three folder delete cases in `scripts/guard.test.ts` from refused to asked. The rules only require approval for a delete, so refusing is stricter than they are. Refuse stays for the other commands. The agent does not loosen its own guard, so the owner makes this edit (noted 2026-12-26).

## Changing agent configuration

- The owner approves every change to `.claude/` and any `CLAUDE.md`, through a pull request.
- A mistake is logged in `docs/agent-issues.md`. When it happens twice, add a control. A mistake that destroys data or leaks a secret gets one at once.
- Prefer lint or CI, then a permission rule, then a hook, then a rule in text.
- Each week, at most 30 minutes: new log rows, broken commands, then rules that are no longer used.

## Permissions, hooks and their limits

- `.claude/settings.json` denies reading and editing `.env` files and the `Agent` tool, and asks before deletes, resets and package changes.
- `.claude/hooks/guard.ts` refuses force pushes, hard resets, recursive deletes, destructive SQL, publishing and deploying and skipping the commit checks. It asks before a delete, a merge, a push to `main`, an edit of the agent's instructions or settings, an upload and a weakened test. It reads command text, so a script or an alias gets past it.
- Claude Code's Bash sandbox runs on macOS, Linux and WSL2, not on native Windows ([sandboxing](https://code.claude.com/docs/en/sandboxing)). Proposal: run the agent in WSL2 or a container with the sandbox on. Not decided.

## Connectors (MCP servers)

The repository configures none: there is no `.mcp.json`. A key never goes into such a file; reference an environment variable.

Sessions in the desktop app have had these from the user's own settings (seen 2026-12-25): a docs connector, artifacts, two browsers (built in and Chrome), computer use, Claude platform docs, scheduled tasks, remote sessions, session management, a connector registry, terminal and widgets. Proposal [18]: turn off computer use, the Chrome browser, scheduled tasks and the connector registry for work on this repository, which needs none of them.

## GitHub

The ruleset `protect-main` requires a pull request, squash merge and the checks `verify` and `commit-messages`, with no bypass. It requires no approval: with one maintainer, a required approval would block every merge, because nobody can approve their own pull request.
