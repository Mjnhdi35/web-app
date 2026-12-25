# Plan: building the headless backend

Status: Approved by the owner on 2026-12-25. It replaces the phase table of [plan 0003](0003-v1-roadmap.md); the principles there still apply, except as noted under "Changes from plan 0003".

## Goal

A headless backend: a developer defines tables and relations at run time and gets real PostgreSQL tables, a REST API, users and permissions, and a way to add their own logic. Requirements are in [v1.md](../requirements/v1.md).

## Starting point

On branch `feat/system-tables-bootstrap`, not committed: `compose.yaml` (PostgreSQL 17), `apps/api/bootstrap.json` describing `sys_tables` and `sys_columns`, a command that creates them, and a function that reads one table definition. The server itself only answers `/health`. CI has no PostgreSQL, so database tests are skipped there.

## Design decisions approved with this plan

1. Each user table is a real table. We store and maintain its definition; the database catalog is only used to detect drift.
2. System tables are described by records, including themselves, in `bootstrap.json`. Code has no per-table class or column list. The fixed part is the two root table names, the keys needed to read them, and the value types.
3. A column record holds facts about the column only. Keys, uniqueness, foreign keys and checks are constraint records. Relation records add names and direction on top of a foreign key.
4. `sys_tables`: `id` (auto number), `name`, `description`.
5. `sys_columns`: `id`, `table_id`, `name`, `position`, `type`, `length`, `precision`, `scale`, `nullable`, `default_value`, `generation`, `description`.
6. The other system tables: `sys_constraints`, `sys_constraint_columns`, `sys_relations`, `sys_indexes`, `sys_index_columns`, `sys_schema_state`, `sys_schema_changes`, `sys_schema_change_steps`.
7. System tables may hold millions of rows. Definitions are loaded per table through indexes, cached with a bounded size, and dropped from the cache only when that table's version changes.
8. Core code holds no SQL and does not import Knex.

## Changes from plan 0003

The server gets HTTP endpoints for schema and data before users and permissions exist, protected by one administrator token from the environment. Every endpoint except `/health` refuses a request without it, and the server refuses to start when it is unset. Plan 0003 allowed no data endpoint before permissions.

Changed by the owner on 2026-12-25, against the T14 row: system tables can be read through the API, including by `GET /data/sys_tables`. They still cannot be written or changed. Secrets added to system tables later (T15) are never returned.

Decided by the owner on 2026-12-25, for T17: there are two kinds of custom endpoint, one written in an extension file and one created at run time through the API and stored in the database. Both take effect by hot reload; the running application is not restarted. Checking how migrations differ between installations comes later. The ADR for T17 must say what a stored endpoint may contain, because stored code that runs on the server gives its author the whole server.

On 2026-12-25 the owner accepted the result of T1 to T14 and dropped T15 to T19 for now. ADR 0006 stays Proposed.

## Tasks

One task is one branch and one pull request, in this order. A task starts only when the one it depends on is merged.

| ID  | Task                                                                                         | Needs         | Done when                                                                                       |
| --- | -------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------- |
| T1  | Merge the starting point                                                                     | -             | `verify` passes; merged on request                                                              |
| T2  | PostgreSQL service in CI                                                                     | T1            | database tests run in CI and a missing database fails the job                                   |
| T3  | ADR 0008 (system model, decisions above) and ADR 0005 (adapter contract)                     | T1            | both Accepted by the owner                                                                      |
| T4  | Packages `core` and `adapter-postgres`; move the existing code                               | T2, T3        | lint refuses a Knex import in `core`; same tests pass                                           |
| T5  | Complete `bootstrap.json` for all system tables; create keys, unique, checks and indexes     | T4            | every record key is described; a bad record is refused by the model and by the database         |
| T6  | Versioned migrations for system tables                                                       | T5            | an empty and a previous-version database both reach the same schema by one command              |
| T7  | Definition loader and cache                                                                  | T5            | one table loads without reading others; a second instance sees a change within 5 seconds        |
| T8  | Change plan and apply: create, rename, delete tables and columns                             | T6, T7        | U1 to U3 pass; a failed change leaves no half state; concurrent changes: one is refused         |
| T9  | Change plan: constraints, relations, indexes, type changes, data loss preview and cost class | T8            | U4 to U8 pass; a destructive change needs confirmation; each step says instant, scan or rewrite |
| T10 | Write engine: create, update, delete, validation, transactions, hook points                  | T9            | U10 and U11 pass; errors name each bad field; a write without ids or filter is refused          |
| T11 | Query engine: fields, filter, sort, pagination, relations                                    | T9            | U9 passes; limits of N2 enforced; values are always parameters                                  |
| T12 | HTTP foundation: administrator token, errors, body limit, request log                        | T4            | a request without the token gets 401; no secret or record value in logs                         |
| T13 | Admin API for schema changes                                                                 | T9, T12       | preview and apply work over HTTP; system tables cannot be changed                               |
| T14 | Data API                                                                                     | T10, T11, T13 | the use cases pass over HTTP; system tables are read-only                                       |
| T15 | ADR 0006, then users, sessions and machine tokens                                            | T14           | sign-in, sign-out, revocation and token expiry tested                                           |
| T16 | Roles and permissions, down to rows and fields                                               | T15           | access is denied by default, including through relations and filters                            |
| T17 | ADR, then extensions: hooks and custom endpoints                                             | T16           | an example extension adds a rule and an endpoint without changing core                          |
| T18 | Schema snapshots                                                                             | T13           | U12 passes; a stale snapshot is refused                                                         |
| T19 | Release: license (ADR 0004), operations (ADR 0007), image, documentation                     | T16, T18      | a new user installs from the README alone                                                       |

The admin frontend and the cloud service get their own plan after T19.

T2 and T3 may run at the same time, as may T10, T11 and T12. Every other task runs alone, because it shares files with its neighbours.

## Instructions for the agent that takes a task

1. Read `CLAUDE.md`, the app or package `CLAUDE.md`, this plan and the ADRs it names. Do one task only.
2. Branch from an up-to-date `main`. Before code, state the files to change and the tests to write.
3. Write the test, see it fail, then write the code. Tests that need a database use a real PostgreSQL.
4. Run `pnpm run verify`. When run-time behaviour changed, start the program and report one successful and one failing call.
5. Stop and ask before: adding a package not named by the task, deleting data or files, changing a decision above, committing, pushing, opening or merging a pull request.
6. Report commands, results, what was not run, and what differs from the plan. A task with a failing or skipped check is not done.

## Risks

- T8 and T9 are the hardest part. If their tests show the system model is wrong, return to T3.
- The single administrator token gives full control. Until T16 the server is for development only.
- Extensions (T17) decide whether complex applications can be built. T10 must leave the hook points, or T17 becomes a rewrite.
- No performance target has been measured on the system itself. N7 is measured at T11.
