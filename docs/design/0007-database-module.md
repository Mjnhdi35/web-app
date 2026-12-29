# Database module split by responsibility

- Status: Proposed by the agent on 2026-12-29 (staff). Nothing here is approved.
- Keeps: ADR 0005 (only the adapter holds Knex and SQL).

## 1. What is wrong today

Read from `packages/adapter-postgres/src`; none of it was reproduced by a run.

| Finding                                                                                  | Cost if left                                      |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------- |
| No pool settings, statement timeout or lock timeout are set                              | One slow query or lock holds connections          |
| Serialization failure and deadlock (`40001`, `40P01`) are not mapped and nothing retries | A passing conflict reaches the caller as an error |
| Drift inspection is in ADR 0005 but not in the interface                                 | A manual change in the database goes unseen       |
| `Adapter` is one interface for connection, schema, records and migration                 | A second database must write all of it at once    |
| No backup or restore command; restore was tried once, by hand, on an older model         | Data loss is found at restore time                |

## 2. Responsibilities

"Agent" is the coding agent: it can write the code and test it on the local Docker database. "Owner" decides, approves packages and runs what destroys data.

| #   | Responsibility      | Holds                                                               | Today           | Agent can do                          | Needs the owner                     |
| --- | ------------------- | ------------------------------------------------------------------- | --------------- | ------------------------------------- | ----------------------------------- |
| R1  | Connection          | Pool, timeouts, TLS, application name, close                        | URL only        | Code, validated configuration, tests  | Limits for production               |
| R2  | Health              | Reachable, readiness, pool in use                                   | Check at start  | `GET /ready`, tests                   | -                                   |
| R3  | Errors              | Driver code to neutral kind, no values or SQL                       | Exists          | Add conflict and timeout kinds        | -                                   |
| R4  | Transactions, locks | Isolation, one schema change at a time, retry of conflicts          | No retry        | Retry with a limit, concurrency tests | Isolation if it changes behaviour   |
| R5  | Records             | Select, insert, update, delete from neutral queries                 | Exists          | Streaming, upsert, aggregation        | Which of them are wanted            |
| R6  | Schema changes      | Create and alter tables, constraints, indexes; cost of a step       | Exists          | Indexes built without blocking writes | Every destructive change            |
| R7  | Definitions         | Load tables from system records, versions                           | Exists          | Code and tests                        | -                                   |
| R8  | Migrations          | Versioned files, pending list, lock                                 | Exists          | New migration files and their tests   | Running them on production          |
| R9  | Inspection          | Compare the real schema with the definitions                        | Missing         | Read-only report                      | Whether to repair                   |
| R10 | Backup and restore  | Dump, restore into an empty database, compare                       | Manual          | Scripts, a restore test               | Where copies live, production runs  |
| R11 | Performance         | Indexes, query plans, data at 1 million rows (N7)                   | Not measured    | Load data, measure, propose           | Targets                             |
| R12 | Observability       | Slow queries, counts, without record values                         | Missing         | Code and tests                        | Logger and metrics packages         |
| R13 | Security            | Parameters only, least database role, TLS, secrets from environment | Parameters only | Tests, documented roles               | Real credentials, roles on a server |
| R14 | Testing             | Sandbox, scratch database, behaviour tests for any adapter          | PostgreSQL only | Shared behaviour suite                | -                                   |
| R15 | A second database   | Another adapter and its capabilities                                | Not started     | Prototype                             | Which database, and when            |

The agent does not: touch a production server, type real credentials, drop a database (a repository hook refuses it), add a package unasked, or edit a released migration.

## 3. Shape

```text
packages/adapter-postgres/src/
  index.ts          puts the parts together as one Adapter
  connection/       R1, R2
  errors/           R3
  transaction/      R4
  records/          R5
  schema/           R6, R7
  migrate/          R8
  inspect/          R9
  observe/          R12
  testing/          R14
```

- In the core, `Adapter` becomes an intersection of small interfaces: `Connection`, `Migrator`, `DefinitionStore`, `RecordStore`, `SchemaStore`, `Inspector`. Callers ask for the one they use.
- Each part is a class that gets the Knex connection; SQL stays inside the adapter.
- A folder appears with its first code, not before.

## 4. Packages

Versions and licences from the npm registry on 2026-12-29. Every licence below is on the allowed list. Their dependencies were not checked.

| Package                      | Version | Licence    | For      | Advice                                               |
| ---------------------------- | ------- | ---------- | -------- | ---------------------------------------------------- |
| `pino`                       | 10.4.0  | MIT        | R12      | Add with R12                                         |
| `pg-query-stream`            | 4.17.1  | MIT        | R5       | Add when data export is built                        |
| `prom-client`                | 15.1.3  | Apache-2.0 | R12      | Later, when something reads the metrics              |
| `pg-listen`                  | 1.7.0   | MIT        | R7       | Not now: version checks already meet N6              |
| `pg-boss`                    | 12.43.0 | MIT        | Webhooks | Not part of this module                              |
| `kysely`                     | 0.29.10 | MIT        | R5, R6   | No: it replaces working Knex code for no new feature |
| `@testcontainers/postgresql` | 12.2.4  | MIT        | R14      | No: Docker Compose already does it                   |

R1 to R4, R6 and R9 need no new package.

## 5. Order

| Step | Content                         | Done when                                                       |
| ---- | ------------------------------- | --------------------------------------------------------------- |
| D1   | R1, R2: settings and `/ready`   | A slow statement is cut off; `/ready` is 503 without a database |
| D2   | R3, R4: conflicts and retry     | Two writers that deadlock both get a defined answer             |
| D3   | Split the interface and folders | All tests pass unchanged                                        |
| D4   | R9: drift report                | A column added by hand is reported                              |
| D5   | R12 and R11                     | N7 is measured and written down                                 |
| D6   | R10                             | A restore test passes                                           |

## 6. Main risk

Splitting before a second database exists shapes the interfaces around guesses. Likely, and it costs rework. Keep D3 to moving code, and do D1 and D2 first: they fix faults a user can meet.

## 7. Questions for the owner

1. Start with D1 and D2? Proposal: yes.
2. Approve `pino` with D5? Proposal: decide then.
