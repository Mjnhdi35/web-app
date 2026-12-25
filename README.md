# web-app

Headless backend for developers. Self-host it or use the hosted cloud.

> The project is at an early stage: tables are defined at run time and read and written over HTTP, and users can sign in, but there are no roles or permissions yet. Use it for development only.

## Requirements

- Node.js 26.13.1 or later 26.x
- pnpm 12.26.0
- Docker with Compose, for PostgreSQL

## Getting started

```sh
pnpm install
pnpm --filter @web-app/api dev
curl http://localhost:3000/health
```

The server does not start without `ADMIN_TOKEN` (at least 32 characters); put one in `.env`, as `.env.example` shows. Every path except `/health` and `/auth/sign-in` needs it, or a user's token, as `Authorization: Bearer <token>`. The administrator token grants everything, so until permissions exist the server is for development only.

## Database

```sh
docker compose up -d --wait
pnpm --filter @web-app/api db:migrate
```

`db:migrate` creates the system tables, or upgrades them to this version. It changes nothing when they are current, and never runs by itself. Back up a production database before running it.

Development defaults come from `.env.example`. To override one, put it in a `.env` file at the root; for example `PORT=8080`.

## API

| Path                                      | What it does                                                       |
| ----------------------------------------- | ------------------------------------------------------------------ |
| `POST /schema/plan`                       | Previews a change to tables, columns, constraints and relations    |
| `POST /schema/apply`                      | Runs a previewed change; `confirmDataLoss` for one that loses data |
| `GET /schema/tables`                      | Lists the tables; `/:name` describes one                           |
| `GET /schema/changes`                     | History of changes; `/:id` shows the steps of one                  |
| `GET`, `POST /data/:table`                | Lists or creates records                                           |
| `GET`, `PATCH`, `DELETE /data/:table/:id` | Reads, changes or deletes one record                               |
| `PATCH`, `DELETE /data/:table`            | Changes or deletes records chosen by `ids` or `filter`             |
| `POST /data/:table/query`                 | Fields, filters, sorting, pages and related records                |

A change to `/schema/plan` can give a table or column a `description` (changed later with `describe`), declare a new column `unique`, or add a column and its relation at once:

```json
{
  "kind": "add_reference",
  "table": "product",
  "name": "category",
  "target": "category",
  "nullable": true
}
```

A new table has its `/data` endpoints at once. System tables (`sys_*`) can be read, not written.

## Users

`db:migrate` also creates the user tables. The administrator token makes the first user:

| Path                     | What it does                                                  | Who           |
| ------------------------ | ------------------------------------------------------------- | ------------- |
| `POST /users`            | Creates a user from `email` and `password` (8 characters up)  | Administrator |
| `PATCH /users/:id`       | Sets a new `password`, or `disabled`                          | Administrator |
| `POST /users/:id/tokens` | Makes a machine token from `name` and `expiresAt`; shown once | Administrator |
| `DELETE /tokens/:id`     | Revokes a machine token                                       | Administrator |
| `POST /auth/sign-in`     | Answers a session token; 10 failures lock for 15 minutes      | Anyone        |
| `GET /auth/me`           | Reads the own record                                          | A user        |
| `POST /auth/sign-out`    | Ends the session                                              | A user        |

A signed-in user can do nothing else until roles exist. A session lasts `SESSION_DAYS` days, 7 by default.

## Checks

`pnpm run verify` runs all of these in order and keeps the output short:

```sh
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run smoke
```

`verify` fails when a test is skipped, and the database tests are skipped without `DATABASE_URL`. Run it with the database:

```sh
docker compose up -d --wait
DATABASE_URL=postgres://app:app@127.0.0.1:55432/app pnpm run verify
```

In PowerShell the second line is `$env:DATABASE_URL='postgres://app:app@127.0.0.1:55432/app'; pnpm run verify`.

## Layout

- `apps/api`: the HTTP API
- `packages/core`: table definitions, change plans, queries and writes, with no SQL
- `packages/adapter-postgres`: the PostgreSQL adapter
- `tooling/typescript`, `tooling/eslint`: configuration shared by the root, the apps and the packages

## Stack

pnpm workspaces, TypeScript, Express 5. PostgreSQL through Knex, with other SQL and NoSQL databases later. Decisions are recorded in [docs/adr](docs/adr).

## License

No license has been chosen yet.
