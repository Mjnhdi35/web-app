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

The server does not start without `ADMIN_TOKEN` (at least 32 characters); put one in `.env`, as `.env.example` shows. It also exits when the database cannot be reached, or lacks a migration and `AUTO_MIGRATE` is not `true`. Every path except `/health` and `/auth/sign-in` needs it, or a user's token, as `Authorization: Bearer <token>`. The administrator token grants everything; give programs and people a user with a role instead.

## Database

```sh
docker compose up -d --wait
pnpm --filter @web-app/api db:migrate
```

`db:migrate` creates the system tables, or upgrades them to this version. It changes nothing when they are current. With `AUTO_MIGRATE=true`, as `dev` has it from `.env.example`, the API does the same itself at start; instances that start together take turns. Unset, the API refuses a database that lags. Back up a production database before either.

Development defaults come from `.env.example`. To override one, put it in a `.env` file at the root; for example `PORT=8080`.

## API

| Path                                             | What it does                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `POST /system/schema/plan`                       | Previews a change to tables, columns, constraints and relations    |
| `POST /system/schema/apply`                      | Runs a previewed change; `confirmDataLoss` for one that loses data |
| `GET /system/schema/tables`                      | Lists the tables; `/:name` describes one                           |
| `GET /system/schema/changes`                     | History of changes; `/:id` shows the steps of one                  |
| `GET`, `POST /system/data/:table`                | Lists or creates records                                           |
| `GET`, `PATCH`, `DELETE /system/data/:table/:id` | Reads, changes or deletes one record                               |
| `PATCH`, `DELETE /system/data/:table`            | Changes or deletes records chosen by `ids` or `filter`             |
| `POST /system/data/:table/query`                 | Fields, filters, sorting, pages and related records                |

A change to `/system/schema/plan` can give a table or column a `description` (changed later with `describe`), declare a new column `is_unique`, or add a column and its relation at once:

```json
{
  "kind": "add_reference",
  "table": "product",
  "name": "category",
  "target": "category",
  "is_nullable": true
}
```

`PATCH /system/data/:table` takes `expected` beside `ids` with one id: fields of the record as they were read. When one of them has changed since, the answer is 409 with the names of those fields and nothing is saved.

`create_table` takes an `idType`, which says how the records of the table are identified and cannot be changed later: `integer` (the default), a number the database counts up, or `uuid`, which the API makes unless the caller sends an `id` of its own with a new record. `add_reference` gives its column the type of the target; a column for `add_relation` must have it.

`describe` on a table also takes a `label`, the name people see, and a `displayColumn`: the `string` or `text` column whose value names a record in the admin. `null` removes either.

A query to `POST /system/data/:table/query` filters with `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in` and `is_null`, combined with `and`, `or` and `not`. On a `string` or `text` field it also takes `contains`, `starts_with` and `ends_with`, which ignore case and read `%` and `_` as ordinary characters; filters of permissions and of bulk updates and deletes do not take these three. `"total": true`, or `?total=true` on `GET /system/data/:table`, adds `total`: how many records match on all pages, among those the caller may read. It costs a second read.

`"after": null`, or `?after=`, asks for pages by the last record instead of `offset`: the answer then holds `next`, to be sent as `after` for the next page with the same `sort`, and `null` on the last one. No record is repeated or skipped while others add and delete, and a deep page is as fast as the first one when an index serves the order and its first field is required. Endpoints take it too.

```json
{ "filter": { "column": "title", "op": "contains", "value": "tea" }, "limit": 20, "total": true }
```

## Endpoints and public content

An endpoint is a stored name over one table, with the methods, fields and filter the administrator gives it. It is called under `/api/:name`, and a public `get` or `post` needs no token. `patch` and `delete` cannot be public, and nothing limits how often a public method is called.

| Path                                                       | What it does                                        | Who                |
| ---------------------------------------------------------- | --------------------------------------------------- | ------------------ |
| `POST /system/endpoints`, `DELETE /system/endpoints/:name` | Creates or removes an endpoint                      | Administrator      |
| `PUT`, `DELETE /system/endpoints/:name/:method`            | Sets or removes a method: fields, filter, who calls | Administrator      |
| `GET`, `POST /api/:name`                                   | Lists or creates records                            | As the method says |
| `GET`, `PATCH`, `DELETE /api/:name/:id`                    | Reads, changes or deletes one record                | As the method says |
| `GET /openapi.json`                                        | OpenAPI 3.1 of the endpoints the caller may use     | Anyone             |

A browser on another origin needs it listed in `CORS_ORIGINS`. The public pages at http://localhost:3001/site show the records of the endpoint named by `CONTENT_ENDPOINT`, `posts` by default.

A new table has its `/system/data` endpoints at once. System tables (`sys_*`) can be read, not written.

## Users

`db:migrate` also creates the user tables. The administrator token makes the first user:

| Path                            | What it does                                                  | Who           |
| ------------------------------- | ------------------------------------------------------------- | ------------- |
| `POST /system/users`            | Creates a user from `email` and `password` (8 characters up)  | Administrator |
| `PATCH /system/users/:id`       | Sets a new `password`, or `is_disabled`                       | Administrator |
| `POST /system/users/:id/tokens` | Makes a machine token from `name` and `expiresAt`; shown once | Administrator |
| `DELETE /system/tokens/:id`     | Revokes a machine token                                       | Administrator |
| `POST /system/auth/sign-in`     | Answers a session token; 10 failures lock for 15 minutes      | Anyone        |
| `GET /system/auth/me`           | Reads the own record                                          | A user        |
| `POST /system/auth/sign-out`    | Ends the session                                              | A user        |

While the database is away, out of connections or too slow, the answer is 503. `DATABASE_POOL` is the most connections one process opens (10) and `DATABASE_TIMEOUT` the seconds a statement may take (15); a schema change has no limit.

A signed-in user can do nothing else until a role grants it or makes them an administrator. A session lasts `SESSION_DAYS` days, 7 by default.

## Admin

`pnpm run dev` serves the admin at http://localhost:3001/admin. Only a user whose role has `is_administrator` can sign in. Make the first one with the administrator token (ids are 1 in a new database):

```sh
TOKEN=<the value of ADMIN_TOKEN>
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"email":"you@example.test","password":"<at least 8 characters>"}' http://127.0.0.1:3000/system/users
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"name":"owner","is_administrator":true}' http://127.0.0.1:3000/system/roles
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -X PUT -d '{"roleId":1}' http://127.0.0.1:3000/system/users/1/role
```

A production server of the admin needs `API_URL` and `ADMIN_URL`.

## Roles and permissions

A user has at most one role. A role has one permission per table and action (`read`, `create`, `update`, `delete`); what is not granted is refused with 403. A role made with `"is_administrator": true` lets a signed-in user do everything the administrator token does; a machine token of that user gets none of it (ADR 0020). Only an administrator manages them:

| Path                                                          | What it does                                           |
| ------------------------------------------------------------- | ------------------------------------------------------ |
| `POST /system/roles`, `DELETE /system/roles/:id`              | Creates (`name`, `is_administrator`) or deletes a role |
| `PUT /system/roles/:id/permissions/:table/:action`            | Grants, with `filter` and `fields` if wanted           |
| `DELETE /system/roles/:id/permissions/:table/:action`         | Takes it away                                          |
| `PUT /system/users/:id/role`, `DELETE /system/users/:id/role` | Gives (from `roleId`) or removes the role              |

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
- `apps/web`: the Next.js app: the admin under `/admin`, and the public pages under `/site`
- `packages/ui`: shared React components
- `packages/model`: tables, fields, relations, filters and errors, as the whole server speaks of them
- `packages/database`: what is asked of any database
- `packages/metadata`: reads the description of the tables and remembers it
- `packages/access`: what a caller may do
- `packages/records`: reads and writes records
- `packages/identity`, `packages/endpoints`, `packages/schema-change`: users and tokens, own addresses, changes of the tables
- `packages/kernel`: starts and stops the parts in order
- `packages/adapter-postgres`: the PostgreSQL adapter
- `packages/adapter-redis`: the cache and the notices over Redis or Valkey
- `packages/validation`: parsing and shared rules
- `packages/structures`: data arranged and searched in memory
- `packages/flow-control`: how much runs at once, and when again
- `packages/cache`, `packages/answers`: texts that may be lost, and the public answers kept in them
- `packages/notices`: says to every process what changed
- `packages/program`: what every program promises when it starts and stops
- `packages/jobs`: what must still be done, and who does it
- `packages/gateway`: which part answers an address, so that one serves the API and the web app
- `packages/sdk`: typed client of the API
- `tooling/typescript`, `eslint.config.js`: configuration shared by all of them

## Stack

pnpm workspaces, TypeScript, Express 5. PostgreSQL through Knex, with other SQL and NoSQL databases later. Decisions are recorded in [docs/adr](docs/adr).

## License

No license has been chosen yet.
