# Plan: configuration, constraints and agent workflow foundation

## Context

The project is an open-source headless backend (self-hosted or on the owner's cloud), with the stack set by the accepted ADR 0001. Several agents will work as "workers", so the way of working, the technical constraints and token economy have to be settled first. At the time of planning the repository held only documents, and `main` had been pushed.

## 1. Lessons from other platforms (read on 2026-12-24)

| Platform  | Worth learning                                                                   | Avoid or note                                                                                                               |
| --------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Directus  | Schema lives in the database, REST and GraphQL are generated, policy permissions | MSCL license (source-available, forbids competing use): **do not copy code**. No composite primary keys                     |
| Strapi 5  | Uses Knex, plugins extend routes and services, export/transfer between instances | Schema sync **drops tables and columns without warning**. Migrations are still experimental and have no down step. No NoSQL |
| Payload 3 | One adapter for MongoDB and SQL, migrations are files in the repository          | Tightly coupled to Next.js. Dev "push" mode conflicts with migrations                                                       |

Not verified: why Strapi dropped MongoDB, and the terms of Strapi's Enterprise license.

## 2. Technical constraints (documented, and agents warn when a change touches them)

1. Core code does not import Knex or SQL types; only an adapter does.
2. Adapters declare their capabilities (transactions, joins, schema changes). Core does not assume every database has them all.
3. No automatic schema change at startup. A destructive change needs a preview and confirmation.
4. Migrations are versioned files run by a separate command, after a backup in production.
5. Self-host and cloud share one code base; configuration comes from environment variables, is checked at startup, and a missing required value stops the process.
6. The repository is public: no secrets or env values in diffs and logs.
7. With no LICENSE, others have no right to reuse the code. Choose one before accepting contributions or releasing.

## 3. Agent workflow

**Roles**

- Main session: plans, delegates, writes code, checks results.
- `.claude/agents/explorer.md`: `model: haiku`, read-only, finds code and summarizes.
- `.claude/agents/reviewer.md`: read-only, fresh context, reviews a diff against the constraints in section 2.
- Add code-writing workers only when there are two truly independent pieces of work. One agent writes at a time, without worktrees.
- No agent teams yet: they are experimental and cost many more tokens.

**Loop**

1. Large or architectural work: plan mode, save the approved plan in `docs/plans/`, a `Proposed` ADR if the architecture changes.
2. A brief for an agent states the goal, the files it may touch, the constraints, the check command and a short report format.
3. Test first, small slices, check in the order format → lint → typecheck → test → build.
4. The reviewer looks at diffs that touch core, adapters, auth or migrations.

**Token economy**

- Root `CLAUDE.md` at most 40 lines, each app's at most 80.
- A rule without `paths:` is always loaded, so keep it short. A rule for one area of code uses `paths:`.
- Create a skill only after a task has repeated.
- Search with `rg` and read only the part needed; long output goes to a log file.
- Call a helper agent only when its result is much shorter than what would have to be read.

**Warnings**

Before anything risky (data loss, hard to undo, breaking a constraint, publishing), the agent states the action, the consequence and how to undo it, then waits for approval.

**Limits of the guardrails**

Pattern-based `deny`/`ask` rules and hooks can be bypassed and are not a security boundary. The real stops are CI and the GitHub ruleset (the owner turns it on once the job names exist).

## 4. Phase 1 steps (branch `chore/phase-1-foundation`)

| #   | Goal                                                                  | Files                                                                                                              | Verification                         |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| 1   | Save the plan, record the workflow                                    | `docs/plans/0001-foundation.md`, `docs/adr/0002-workflow.md`                                                       | read the diff                        |
| 2   | Workspace, TypeScript 6.0 strict ESM, Node 26.13.1, pnpm 12.26.0      | `package.json`, `pnpm-workspace.yaml`, lockfile, `tsconfig*.json`, `.nvmrc`                                        | `pnpm install`, `pnpm run typecheck` |
| 3   | ESLint, Prettier, Vitest                                              | root config files                                                                                                  | `format:check`, `lint`               |
| 4   | `apps/api` with Express 5 and `GET /health`, test first               | `apps/api/**`                                                                                                      | test fails then passes; run `dist/`  |
| 5   | CI: jobs `verify` and `commit-messages`                               | `.github/workflows/ci.yml`, `scripts/*`                                                                            | tests for the scripts                |
| 6   | `ask`/`deny` permissions, empty attribution, hook against attribution | `.claude/settings.json`, `.claude/hooks/*`                                                                         | test the hook with sample JSON       |
| 7   | Documents, rules, two agents                                          | `CLAUDE.md`, `apps/api/CLAUDE.md`, `.claude/rules/{git,dependencies,workflow}.md`, `.claude/agents/*`, `README.md` | count lines; each rule has a check   |
| 8   | Push the branch, open a pull request, wait for CI                     |                                                                                                                    | CI green; **no merge**               |

Notes:

- The agent does not add `permissions.allow` itself (that would widen its own permissions); it gives the owner the JSON to paste.
- The hook matcher is `Bash|PowerShell`.
- Existing commit history is kept, not rewritten into `chore: initial commit`.
- Docker Compose arrives with the first feature that writes data.

## 5. ADRs to settle after Phase 1, in order

1. **0003 Source of truth for the content schema** (database, code files, or hybrid). Leaning: the database at runtime, with a versioned snapshot export.
2. **0004 License.**
3. **0005 Database adapter contract.**
4. **0006 Auth and permissions.**
5. **0007 Operations and cloud:** customer isolation, backup, upgrades, observability.

## Final report

Commands run, exit codes, tests passed and failed, the pull request link, and what was not run and why.
