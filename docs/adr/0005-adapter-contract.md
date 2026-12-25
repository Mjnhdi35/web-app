# 0005. Database adapter contract

- Status: Accepted
- Date: 2026-12-25

## Context

PostgreSQL is first; other SQL and NoSQL systems are a goal (ADR 0001). The core must hold no SQL and must not assume what a database can do (requirement N8). The system model is ADR 0008.

## Decision

### Packages

| Package                     | Path                        | Holds                                                                                           |
| --------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| `@web-app/core`             | `packages/core`             | Definitions, `bootstrap.json`, validation, change plans, neutral queries, the adapter interface |
| `@web-app/adapter-postgres` | `packages/adapter-postgres` | The only package that imports Knex or a driver, and the only one that holds SQL                 |

`core` imports no adapter. `apps/api` creates the adapter from configuration and hands it to the core. Lint refuses a Knex or driver import outside the adapter.

### What an adapter does

| Area           | Operations                                                                   |
| -------------- | ---------------------------------------------------------------------------- |
| System tables  | Create them from the model, and migrate them by an explicit command          |
| Records        | Run a neutral query; create, update and delete from a neutral write          |
| Schema changes | Run neutral steps, and say for each whether it is instant, scans or rewrites |
| Coordination   | Run work in a transaction; hold the one lock for schema changes              |
| Inspection     | Report where the real schema differs from the definitions                    |
| Lifecycle      | Connect and close                                                            |

An operation enters the TypeScript interface with the task that first calls it.

### Capabilities

An adapter declares `transactions`, `transactionalSchemaChanges` and `joins`. The core reads them and either works another way or refuses with a clear error.

### Rules

- Values are always query parameters. Table and column names come only from stored definitions (N1).
- Database errors leave the adapter as neutral kinds (duplicate value, missing reference, value required, check failed, unavailable), with the table and columns concerned. Driver messages and record values are not passed on.
- One set of behaviour tests, written against the interface, is run for every adapter.

## Not chosen

- Passing Knex builders through the core: every other database would have to imitate Knex.
- A full interface written now: without callers it would be guessed.

## Consequences

- A second adapter may show that an operation is shaped around PostgreSQL. The interface is internal and may change until a release.
- System table migrations belong to each adapter.
