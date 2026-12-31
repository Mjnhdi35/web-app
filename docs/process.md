# How we work

## What only a person can do

Configuration cannot block these.

- Notes, monthly, the time from branch to merge and the number of bugs found after merge.
- Merges only what they can explain. The agent names the parts to read carefully.
- Sets a token budget and picks the model by difficulty: a small model for small, well-defined work.
- Keeps the specification and the decisions (ADRs), and notes what they changed by hand.
- Gives the goal, scope and criteria with the request.
- Starts a new session for a new task.
- Reads a permission prompt before allowing it.

## Changing agent configuration

- The owner approves every change to `.claude/` and any `CLAUDE.md`, through a pull request. Each pull request has one reason.
- A mistake is logged in `docs/agent-issues.md`. When it happens twice, add a control. A mistake that destroys data or leaks a secret gets one at once.
- Prefer lint or CI, then a permission rule, then a hook, then `disallowed-tools` of a skill, and only then a rule in text.
- Each week, at most 30 minutes: new log rows, broken commands, then rules that are no longer used.
- A new or changed role is tried on three real requests, one of which it should refuse, before it is merged. The same three are run again after a Claude Code or model update.

## Permissions, hooks and their limits

- `.claude/settings.json` denies reading and editing `.env` files, the `Agent` tool and the tools that set the model or the effort of a session. It asks before deletes, `git clean`, `git restore`, Docker removals and running downloaded packages.
- `.claude/hooks/guard.ts` draws the line at this machine. It refuses what reaches further (force pushes, publishing, releasing, deploying, infrastructure changes, destroying data on another database host) and `.env` files. It asks before what only changes this machine (hard resets, recursive deletes, destroying local data, discarding uncommitted work), before data is uploaded or a test is weakened. It reads Bash, PowerShell and commands typed into a terminal tab. It reads command text, so a script, an alias or a connection string held in a variable gets past it.
- `.claude/hooks/format.ts` runs Prettier on each file the agent edits or writes. A file changed by a shell command is not formatted.
- The owner chooses the model and the effort; no role or skill sets them. `reviewer` cannot use the edit tools for the turn that loads it.
- Claude Code's Bash sandbox runs on macOS, Linux and WSL2, not on native Windows ([sandboxing](https://code.claude.com/docs/en/sandboxing)). Proposal: run the agent in WSL2 or a container with the sandbox on. Not decided.

## Connectors (MCP servers)

The repository configures none: there is no `.mcp.json`. A key never goes into such a file; reference an environment variable.

Sessions in the desktop app have had these from the user's own settings (seen 2026-12-25): a docs connector, artifacts, two browsers (built in and Chrome), computer use, Claude platform docs, scheduled tasks, remote sessions, session management, a connector registry, terminal and widgets. Proposal: turn off computer use, the Chrome browser, scheduled tasks and the connector registry for work on this repository, which needs none of them.

## GitHub

The ruleset `protect-main` requires a pull request, squash merge and the checks `verify` and `commit-messages`, with no bypass. It requires no approval: with one maintainer, a required approval would block every merge, because nobody can approve their own pull request.
