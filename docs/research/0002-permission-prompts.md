# Permission prompts

Question: why does the agent's work prompt so often, and what would reduce it? It serves task 5 of `docs/plans/0008-agent-config-repair.md`. Read on 2026-12-27.

## Findings

From [Claude Code permissions](https://code.claude.com/docs/en/permissions):

- Rules are applied in the order deny, ask, allow. An ask rule prompts even when an allow rule also matches.
- A compound command runs without a prompt only when every part is allowed.
- An allow rule skips past only some known-safe variable assignments before a command.
- Some read-only commands, such as `ls`, `cat` and read-only `git`, need no rule.
- In `auto` mode commands run without routine prompts and a classifier checks them instead. Allow rules therefore matter mostly in the Manual and `acceptEdits` modes.

From this machine's session logs for the project:

- 591 of 617 shell commands were compound (chained, piped or several lines).
- 59 commands started with `python`, 35 with `export` and 14 with a `DATABASE_URL=` assignment.
- `.claude/settings.json` has `ask` and `deny` lists and no `allow` list.
- The guard refused a read-only counting script because its text named a command that removes Docker data.

## Recommendation (proposal)

1. Use `auto` mode for routine work. Ask rules still apply.
2. The agent runs one short command per call, with no `cd` and no inline scripts.
3. For Manual and `acceptEdits` modes, the owner adds this inside `permissions`:

```json
"allow": [
  "Bash(pnpm run verify *)",
  "Bash(pnpm run format:check *)",
  "Bash(pnpm run lint *)",
  "Bash(pnpm run typecheck *)",
  "Bash(pnpm run build *)",
  "Bash(pnpm test *)",
  "Bash(pnpm exec prettier *)",
  "Bash(git fetch *)",
  "Bash(git switch *)",
  "Bash(git add *)",
  "Bash(git commit *)",
  "Bash(docker compose up *)",
  "Bash(gh pr view *)",
  "Bash(gh pr list *)",
  "Bash(gh pr checks *)"
],
```

4. So that `pnpm run verify` needs no assignment in front, the owner can set `DATABASE_URL` under `env` in `.claude/settings.local.json`.

The agent does not apply 3 or 4: they loosen its own permissions.

## Open points

- Which prompts the owner saw, and in which mode, is not known.
- Neither the list nor the `env` setting has been tried.
- The last 190 characters of the documentation page were not read.
