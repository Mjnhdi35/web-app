# web-app

Headless backend for developers. Self-host it or use the hosted cloud.

> The project is at an early stage: tables are defined at run time and read and written over HTTP, and users can sign in and get the records their role grants. Use it for development only.

## Requirements

- Node.js 26.13.1 or later 26.x
- pnpm 12.26.0
- Docker with Compose, for PostgreSQL

## Getting started

```sh
pnpm install
docker compose up -d --wait
pnpm --filter @web-app/api db:migrate
pnpm --filter @web-app/api dev
curl http://localhost:3000/health
```

The server does not start without `ADMIN_TOKEN` (at least 32 characters); put one in `apps/api/.env`, as `apps/api/.env.example` shows. It also exits when the database cannot be reached, or lacks a migration and `AUTO_MIGRATE` is not `true`. Every path except `/health` and `/auth/sign-in` needs it, or a user's token, as `Authorization: Bearer <token>`. The administrator token grants everything; give programs and people a user with a role instead.

## Database

```sh
docker compose up -d --wait
pnpm --filter @web-app/api db:migrate
```

`db:migrate` creates the system tables, or upgrades them to this version. It changes nothing when they are current. With `AUTO_MIGRATE=true`, as `dev` has it from `apps/api/.env.example`, the API does the same itself at start; instances that start together take turns. Unset, the API refuses a database that lags. Back up a production database before either.

Each app and package has its own `.env.example`; there is none at the root. The API loads `apps/api/.env.example`, then `apps/api/.env`, for example with `PORT=8080`. The web app's `dev` loads `apps/web/.env.example`, then `apps/web/.env`. Database tests read `DATABASE_URL` from the shell or `packages/adapter-postgres/.env`. The other packages read no variable.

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

A query to `POST /data/:table/query` filters with `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in` and `is_null`, combined with `and`, `or` and `not`. On a `string` or `text` field it also takes `contains`, `starts_with` and `ends_with`, which ignore case and read `%` and `_` as ordinary characters; filters of permissions and of bulk updates and deletes do not take these three. `"total": true`, or `?total=true` on `GET /data/:table`, adds `total`: how many records match on all pages, among those the caller may read. It costs a second read.

```json
{ "filter": { "column": "title", "op": "contains", "value": "tea" }, "limit": 20, "total": true }
```

## Endpoints and public content

An endpoint is a stored name over one table, with the methods, fields and filter the administrator gives it. It is called under `/api/:name`, and a public `get` or `post` needs no token. `patch` and `delete` cannot be public, and nothing limits how often a public method is called.

| Path                                         | What it does                                        | Who                |
| -------------------------------------------- | --------------------------------------------------- | ------------------ |
| `POST /endpoints`, `DELETE /endpoints/:name` | Creates or removes an endpoint                      | Administrator      |
| `PUT`, `DELETE /endpoints/:name/:method`     | Sets or removes a method: fields, filter, who calls | Administrator      |
| `GET`, `POST /api/:name`                     | Lists or creates records                            | As the method says |
| `GET`, `PATCH`, `DELETE /api/:name/:id`      | Reads, changes or deletes one record                | As the method says |
| `GET /openapi.json`                          | OpenAPI 3.1 of the endpoints the caller may use     | Anyone             |

A browser on another origin needs it listed in `CORS_ORIGINS`. The public pages at http://localhost:3001/site show the records of the endpoint named by `CONTENT_ENDPOINT`, `posts` by default.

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

A signed-in user can do nothing else until a role grants it or makes them an administrator. A session lasts `SESSION_DAYS` days, 7 by default.

## Admin

`pnpm run dev` serves the admin at http://localhost:3001. Only a user whose role has `administrator` can sign in. Make the first one with the administrator token (ids are 1 in a new database):

```sh
TOKEN=<the value of ADMIN_TOKEN>
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"email":"you@example.test","password":"<at least 8 characters>"}' http://127.0.0.1:3000/users
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"name":"owner","administrator":true}' http://127.0.0.1:3000/roles
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -X PUT -d '{"roleId":1}' http://127.0.0.1:3000/users/1/role
```

A production server of the admin needs `API_URL` and `ADMIN_URL`.

## Roles and permissions

A user has at most one role. A role has one permission per table and action (`read`, `create`, `update`, `delete`); what is not granted is refused with 403. A role made with `"administrator": true` lets a signed-in user do everything the administrator token does; a machine token of that user gets none of it (ADR 0020). Only an administrator manages them:

| Path                                            | What it does                                        |
| ----------------------------------------------- | --------------------------------------------------- |
| `POST /roles`, `DELETE /roles/:id`              | Creates (`name`, `administrator`) or deletes a role |
| `PUT /roles/:id/permissions/:table/:action`     | Grants, with `filter` and `fields` if wanted        |
| `DELETE /roles/:id/permissions/:table/:action`  | Takes it away                                       |
| `PUT /users/:id/role`, `DELETE /users/:id/role` | Gives (from `roleId`) or removes the role           |

`filter` chooses the records a role reaches, and `{ "$user": "id" }` stands for the caller. `fields` lists the columns it may read or write besides `id`. Without them a permission covers every record or column.

```json
{ "filter": { "column": "owner", "op": "eq", "value": { "$user": "id" } }, "fields": ["title"] }
```

A record outside the filter is answered like one that does not exist. Every table reached through a relation needs `read` of its own, and choosing records to update or delete by `filter` needs `read` too. A column that a filter uses cannot be deleted or given another type. A relation with `onDelete: cascade` removes related records without asking for a permission on them.

## Checks

`pnpm run verify` runs all of these in order and keeps the output short:

```sh
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run test:built
pnpm run smoke
pnpm run e2e
```

`build` empties each `dist/` first (`pnpm run clean` does only that) and compiles the tests with the code, so `test:built` and `e2e` run the JavaScript that ships. `pnpm test <name>` builds and then tests; `pnpm run test:source` is a quick run on the TypeScript while writing code, and is not a check.

`e2e` runs the built programs against a database it creates and drops.

`pnpm run dev` starts the database container, then the API on port 3000 and the admin on port 3001, which restart or reload on change; `Ctrl+C` stops both. It needs an administrator token; `pnpm run dev --random-token` makes one up for that run.

`pnpm run benchmark` times the reads of one million records in a database of its own (needs `DATABASE_URL`); it is not part of `verify`.

`verify` fails when a test is skipped, and the database tests are skipped without `DATABASE_URL`. Run it with the database:

```sh
docker compose up -d --wait
DATABASE_URL=postgres://app:app@127.0.0.1:55432/app pnpm run verify
```

In PowerShell the second line is `$env:DATABASE_URL='postgres://app:app@127.0.0.1:55432/app'; pnpm run verify`.

## Layout

- `apps/api`: the HTTP API
- `apps/web`: the Next.js app: the admin, and the public pages under `/site`
- `packages/ui`: shared React components
- `packages/core`: table definitions, change plans, queries and writes, with no SQL
- `packages/adapter-postgres`: the PostgreSQL adapter
- `packages/validation`: parsing and shared rules
- `packages/sdk`: typed client of the API
- `packages/fields`: form rules from field definitions
- `tooling/typescript`, `tooling/eslint`: configuration shared by the root, the apps and the packages

## Stack

pnpm workspaces, TypeScript, Express 5. PostgreSQL through Knex, with other SQL and NoSQL databases later. Decisions are recorded in [docs/adr](docs/adr).

## License

No license has been chosen yet.
