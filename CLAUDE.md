# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Headless backend for developers, inspired by Directus and Strapi: open source, self-hosted or run as the owner's cloud service. Do not assume feature parity with either, and do not copy Directus code (its license forbids competing use). The user writes in Vietnamese; reply in Vietnamese.

## Apps

| App                | Path                        | Work here for                                   |
| ------------------ | --------------------------- | ----------------------------------------------- |
| `api`              | `apps/api`                  | HTTP server (Express 5)                         |
| `web`              | `apps/web`                  | Admin and the public pages `/site` (Next.js)    |
| `ui`               | `packages/ui`               | Shared React components and theme               |
| server packages    | `packages/CLAUDE.md`        | Model, records, access and more, in layers      |
| `validation`       | `packages/validation`       | The only way into zod: parsing and shared rules |
| `adapter-postgres` | `packages/adapter-postgres` | The only code that uses Knex and SQL            |
| `sdk`              | `packages/sdk`              | Typed client of the API, for frontends          |
| repo tools         | `scripts/`                  | CI checks and code shared with hooks            |
| tooling            | `tooling/`                  | Shared TypeScript config                        |

The server packages (`model` up to `kernel`) hold no SQL and are what "core" means below. Their boundary to adapters is ADR 0005, their layers ADR 0031; lint refuses a `knex` or `pg` import outside an adapter, and a test an import of a higher layer.
Before working in an app or package, read its `CLAUDE.md` with the Read tool; a shell command does not load it.

## Commands (run at the root)

The work is editing files and code. Run `verify`, tests or a review only when the owner asks; CI checks every pull request.

`pnpm install`, then `pnpm run verify`: every check with short output, full logs in `.logs/`. Single steps: `format:check`, `lint`, `typecheck`, `build`, `test:built`, `smoke` (runs the built API), `e2e`. Tests run on the compiled `dist/`; `build` empties it first (`pnpm run clean` only empties). `pnpm run format` rewrites files.
`verify` fails on any skipped test. Database tests need `DATABASE_URL`: after `docker compose up -d --wait`, run `DATABASE_URL=postgres://app:app@127.0.0.1:55432/app pnpm run verify` (PowerShell: `$env:DATABASE_URL='postgres://app:app@127.0.0.1:55432/app'; pnpm run verify`).
Development: `pnpm run dev` starts the database container, the API (port 3000), which migrates and restarts on change, and the web app (port 3001), rebuilding the packages it imports (`--random-token` makes an administrator token for that run). Run it, `verify` and other long commands in a terminal tab. `pnpm --filter @web-app/api db:migrate` only creates or upgrades the system tables.
One test file: `pnpm test config.test` (builds first; the filter matches the compiled file). One test by name: `pnpm test -t "PORT"`. While writing code, `pnpm run test:source` skips the build and does not count as a check. `pnpm run benchmark` times reads at 1 million rows.

## Running programs

The owner leaves the database container and the apps running for you to work against.

- Before starting one, ask it: `curl http://127.0.0.1:3000/health` (API), `curl -I http://localhost:3001` (admin), `docker compose ps` (database). If it answers, use it; both apps reload on change.
- Never stop or restart a process you did not start, and never run `docker compose down`.
- When you need your own API, for another token or setting, give it another port (`PORT=3917`) and stop it afterwards by the task that started it. Do not start a second admin from the same folder.
- `verify` and `build` empty each `dist/`, so a running admin can fail until the build ends; say so before running them.

## Roles

The roles are skills: `researcher`, `planner`, `designer`, `tester`, `senior`, `staff`, `reviewer`, `dba`, `devops`. Before a task, load one with the Skill tool: the one the user names, otherwise the one that fits the work. Start the answer with `Role: <name>`. One role per turn: when work needs several, do the first, save its result to a file and propose the next. A short question that only needs an answer takes no role.

## Changing agent config

Changes to `.claude/` and any `CLAUDE.md` need the owner's approval; see `docs/process.md`.

## Constraints (warn the user before anything that would break one)

1. Core code never imports Knex or SQL types; only a database adapter does. PostgreSQL is first, other SQL and NoSQL systems are a goal.
2. Adapters declare their capabilities (transactions, joins, schema changes). Core assumes none of them.
3. Startup changes only the system tables, by versioned migrations, and only with `AUTO_MIGRATE=true` (ADR 0016). A destructive change needs a preview and the user's confirmation. The database is the authority for the content schema; snapshot files are applied only by command (ADR 0003).
4. Migrations are versioned files run by an explicit command, after a backup in production.
5. Self-host and cloud share one code base. Configuration comes from the environment and is validated at startup.
6. The repository is public: no secrets or env values in diffs or logs.
7. There is no license yet. Do not invite outside contributions or publish releases before one is chosen.
8. Do not copy or translate code, text or assets of another product; learn from its public documentation only (`.claude/rules/legal.md`).

Decisions are in `docs/adr/`, approved plans in `docs/plans/`, requirements in `docs/requirements/`, research in `docs/research/`, how we work in `docs/process.md`, running and releasing in `docs/operations.md`, working rules in `.claude/rules/`, skills in `.claude/skills/`.
