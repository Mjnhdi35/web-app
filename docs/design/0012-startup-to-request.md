# 0012: From the start of the process to a request

Status: Proposed (2026-12-30). Orders [0009](0009-core-restructure.md) and [0011](0011-flows-and-structures.md) from the database upwards, and adds the connection and the start.

## 1. Requirement

The owner, 2026-12-30: "Ta tối ưu từ db đến nodejs trước. Vì các model mô tả trong dự án này làm req phức tạp nên mới tối ưu cả quy trình từ khi start app, kết nối đến db." (Optimise from the database to Node.js first. The described models make a request complicated, so optimise the whole path, from starting the app and connecting to the database.)

## 2. Today

Counted from the code, not measured.

| Step                          | What happens                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Connect                       | `knex({ client: 'pg', connection: url })`: default pool (2 to 10), no timeout on a statement, a lock or the wait for a connection |
| Start                         | The system model is loaded one table at a time, `loadTable` each: about 20 transactions of up to 11 queries                       |
| Service use of a system table | `systemTable` loads the definition again on every call (change history, table description); `tableOf` asks its version every 2 s  |
| Every read                    | A transaction around it, also around a single statement: `begin`, the query, `commit`                                             |
| Signed-in request             | Session, user and role are three such reads; then the access check reads the user again                                           |
| Record request                | A model object with its own query and write functions is built for it                                                             |

The cause: a system table, whose shape is fixed by the code, is handled like a table the developer defined at run time.

## 3. Layers, from the database up

### 3.1 Connection

| Setting                         | Value                | Reason                                            |
| ------------------------------- | -------------------- | ------------------------------------------------- |
| `DATABASE_POOL_MAX`             | 1 to 100, default 10 | Instances × this must fit `max_connections`       |
| Pool minimum                    | 0                    | An idle connection the server dropped is not kept |
| `DATABASE_STATEMENT_TIMEOUT_MS` | default 30 000       | A slow query gives its connection back            |
| Wait for a connection           | 5 s, then 503        | Today 60 s                                        |
| `application_name`              | `web-app-api`        | Visible in `pg_stat_activity`                     |

- Schema changes and migrations lift the statement timeout for their transaction (`set local`), and wait at most 5 s for a lock, then answer 409.
- A timed-out statement and a timed-out wait become `AdapterError` `unavailable`. Today the second has no code and answers 500.

### 3.2 System tables are code

The definitions of the system tables come from `bootstrap.json`, built once at start, and are not read from the database. The migrations are what guarantees that the database matches.

- `sys_users` is the exception: a developer adds columns to it, so its definition is part of the snapshot.
- Services get a typed reader per system table instead of `systemTable` and `tableOf` (0009, R1).
- Constraint names follow record ids, which differ between databases for tables added later. No code may match a system table's constraint by the name in `bootstrap.json`; the slice checks this.

### 3.3 Reads of one statement

```ts
interface Adapter {
  /** One statement, so it needs no transaction to be consistent. */
  select(table: TableDefinition, selection: Selection): Promise<Row[]>;
}
```

`readRecords` stays for reads that must agree with each other, such as a page with its total and relations.

### 3.4 Start

1. Read the configuration; refuse what is wrong.
2. Ask for pending migrations (this is also the check that the database answers).
3. Load the metadata snapshot in one transaction (0011, section 3).
4. Listen.

The number of queries depends on the number of system tables, not on the number of developer tables. A failure at 2 or 3 closes the pool and exits with code 1, as now.

### 3.5 Request

1. `identify`: principal and revision, one statement (0009).
2. Snapshot from memory; grants from the snapshot.
3. One query object and one writer, made at start, serve every table. Hooks are looked up by table name.

The owner, 2026-12-30: "Vẫn dùng awilix. Tôi kêu bạn viết như class mà. Dùng DI để giải quyết vấn đề mà" (keep awilix; write it as classes; solve the problem with DI).

So `awilix`, `Kernel`, `Registry` and model classes stay. What changes is how long the objects live: everything is a class, registered once and given its dependencies by name, and nothing is built per request.

| Class                                                    | Lifetime  | Takes                                       |
| -------------------------------------------------------- | --------- | ------------------------------------------- |
| `MetadataCache`                                          | singleton | `adapter`                                   |
| `AccessCheck`                                            | singleton | `metadata`                                  |
| `QueryService` (today the closures of `createQueries`)   | singleton | `adapter`, `metadata`                       |
| `WriteService` (today the closures of `createWriter`)    | singleton | `adapter`, `metadata`, `hooks`              |
| `ModelService`                                           | singleton | `queries`, `writer`, `access`               |
| `UsersModel extends ModelService`                        | singleton | the same, and `users`, `sessions`, `tokens` |
| `UserRepository`, `SessionRepository`, `TokenRepository` | singleton | `adapter`, `systemModel`                    |

- The methods of `ModelService` take the table: `page(table, caller, query)`. A table with no class of its own is served by the one default instance.
- `Registry` maps a table to the name of a registered model, so a module adds a class and `awilix` builds it once.
- What belongs to one request (the caller, the snapshot) is passed as an argument, so no request scope is opened.
- Only `apps/api` imports `awilix`. A class of the core takes a plain object of dependencies and knows nothing of the container.

## 4. Slices, from the database up

| Slice | Content                                                                    | Migration | Done when                                                                             |
| ----- | -------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------- |
| S1    | Connection settings and error mapping                                      | none      | A slow statement is cut; a full pool answers 503                                      |
| S2    | `select`; system definitions from code                                     | none      | No `loadTable` of a system table except `sys_users`                                   |
| S3    | `sys_meta`, `identify`, snapshot (F4); `sys_fields.options`                | 009, 010  | A signed-in read without relations is 2 queries; a withdrawn grant is refused at once |
| S4    | Start sequence; queries, writer and models as singleton classes through DI | none      | Start does a fixed number of queries                                                  |

Each slice counts the statements of a start and of each kind of request (the `query` event of Knex) in a test, so the gain is shown and cannot slip back.

The HTTP layer (typed caller, rate limit) comes after S4.

## 5. Rejected

- Generating TypeScript for the system tables and committing it: two sources for one model. It is built from `bootstrap.json` at start.
- Another query library or raw driver: the cost is in how often the database is asked, not in Knex.
- Caching sessions: a revoked session would keep working.

## 6. Test ideas

- Timeout: a `pg_sleep` past the limit; a schema change longer than the limit still ends.
- Pool of 1 with two waiting requests.
- Start against a database with 0 and with 100 developer tables: same number of statements.
- `sys_users` with an added column is readable and writable after a restart.

## 7. Not checked

- No statement was counted or timed; section 2 is from reading the code.
- Whether every use of a system table definition needs only its columns.

## 8. One flow end to end: the record form

The owner, 2026-12-30: the dynamic form is a description read from the API that the frontend turns into a form, so the flow goes from the frontend to the API, to the database and back. That whole round trip is what is optimised.

Editing a record today, counted from the code:

| Step           | Call                                                       | In the API                                                                       |
| -------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Layout         | `GET /auth/me`                                             | Session, user, role; then user and role again                                    |
| Page           | `GET /auth/me`, the same again                             | the same                                                                         |
| Page, after it | `GET /schema/tables/:name`                                 | Session, user, role; loads the table, loads `sys_tables` to find the description |
| Page, after it | `GET /data/:table/:id`                                     | Session, user, role; one read                                                    |
| Browser        | builds the form from the description (`lib/table-form.ts`) | none                                                                             |
| Save           | `PATCH /data/:table` through `lib/forward.ts`              | Session, user, role; checks; one write                                           |

Four calls before the form shows, three of them one after the other, and some tens of statements.

| Change                                                                   | Where | Needs   |
| ------------------------------------------------------------------------ | ----- | ------- |
| `currentAdministrator` runs once per rendered request (`cache` of React) | `web` | nothing |
| Description and record are asked for together                            | `web` | nothing |
| `identify` in one statement                                              | `api` | S3      |
| Description answered from the snapshot                                   | `api` | S2, S3  |

Target: three calls, about five statements. The description stays data (`GET /schema/tables/:name`); how it looks stays in the frontend, and the value rules are shared in `@web-app/validation`.

Not covered: the description is for administrators only, so a role user or a frontend of someone else cannot build a form from it, except for public endpoints through `/openapi.json`.
