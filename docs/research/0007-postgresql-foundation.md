# 0007: The PostgreSQL foundation, and what Figma's history teaches

Read on 2026-12-31. Nothing here is approved.

## Question

The owner, 2026-12-31: build from the foundation up; you do not understand PostgreSQL; learn from how Figma runs its database on PostgreSQL. The decision it serves: what to fix first under the admin and the API.

## 1. Figma

| Stage | What happened                                                                                                                                                                         | Source                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 2020  | One large PostgreSQL. First: bigger machine, read replicas, new databases for new features, PgBouncer when connections reached thousands                                              | [multiple databases](https://www.figma.com/blog/how-figma-scaled-to-multiple-databases/)  |
| 2022  | Vertical partitioning: groups of tables moved to their own databases, chosen by measured load (`pg_stat_activity`) and few links to other tables; logical replication with a way back | same                                                                                      |
| 2023  | Horizontal sharding, only after vacuum and write limits on tables of terabytes; tables sharing a key kept together; logical shards (views) before physical ones                       | [sharding](https://www.figma.com/blog/how-figmas-databases-team-lived-to-tell-the-scale/) |

Price of each step: across databases there are no joins, foreign keys or transactions.

What applies here:

- One database, measured, is the right design until a measurement says otherwise.
- Every step was incremental, tested on real traffic and reversible.
- A pooler may sit between the API and PostgreSQL, so nothing may depend on session state. The advisory locks here end with their transaction, which suits that; a full check was not made.
- Tables that always change together should stay together; this matters for the system tables.

What does not apply: sharding, a query proxy, replicas.

## 2. PostgreSQL facts that matter here

| Fact                                                                                                                                                                          | Source                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `statement_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout` are 0 (off) by default; the docs advise setting them per role or session, not in `postgresql.conf` | [client settings](https://www.postgresql.org/docs/17/runtime-config-client.html) |
| Most `ALTER TABLE` forms take `ACCESS EXCLUSIVE`; adding a foreign key takes `SHARE ROW EXCLUSIVE` on both tables                                                             | [ALTER TABLE](https://www.postgresql.org/docs/17/sql-altertable.html)            |
| A foreign key or check added `NOT VALID` skips the scan; `VALIDATE CONSTRAINT` later does not block reads or writes                                                           | same                                                                             |

## 3. This project against them

Read from the code of pull request 42 and the local database (PostgreSQL 17.12). No load was applied.

| #   | Found                                                                                                                                     | What it causes                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P1  | No statement, lock or idle timeout; the local server has all three at 0                                                                   | One stuck query or forgotten transaction holds a connection for ever                                              |
| P2  | The pool is Knex's default, at most 10 connections, not configurable                                                                      | Ten slow requests stop the API                                                                                    |
| P3  | A schema change first takes `ACCESS EXCLUSIVE` on every touched table, then counts and alters, in one transaction, with no `lock_timeout` | While it waits behind one long read, later queries on that table queue behind it; reads stop for the whole change |
| P4  | Indexes are built without `CONCURRENTLY`, constraints without `NOT VALID`                                                                 | Writes are blocked for as long as a large table is scanned                                                        |
| P5  | Codes `57014` (cancelled) and `55P03` (lock not available) would map to `other`                                                           | Timeouts, once set, would answer the wrong status                                                                 |
| P6  | Constraints and indexes are named from record ids: `sys_t10_pkey`, `sys_f32_idx`, `sys_x8`                                                | A log, a plan or a lock view does not say which table or field                                                    |
| P7  | System tables and the developer's tables share the schema `public`, told apart by the `sys_` prefix                                       | No separate grants or backup for the two                                                                          |
| P8  | Pages use `limit` and `offset`, with an exact count when asked                                                                            | Late pages and counts grow with the table; 2.5 to 3 ms at 100 000 records (design 0011)                           |
| P9  | `contains` is `ilike '%x%'`                                                                                                               | No B-tree index helps; a large table is scanned. A `pg_trgm` index would (not tested)                             |

P1, P3 and the queueing in P3 are from documented PostgreSQL behaviour and the code; none was reproduced.

## 4. Proposal, from the root up

| Step | Content                                                                                                            | Why here                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 1    | Timeouts, pool size from the environment, error codes (P1, P2, P5)                                                 | Small, no migration, protects everything built later              |
| 2    | The system model: names of tables, columns, constraints and indexes; its own schema (P6, P7). Design and ADR first | Every released migration makes it dearer; nothing is released yet |
| 3    | Safe schema changes: `lock_timeout` with retry, weaker locks, `NOT VALID`, `CONCURRENTLY` (P3, P4)                 | Needs an ADR: the last two break "one change, one transaction"    |
| 4    | Metadata snapshot (ADR 0022)                                                                                       | Built on the final model, so after step 2                         |
| 5    | Search and keyset pages (P8, P9)                                                                                   | When the list screen needs them                                   |
| 6    | The admin screens ([research 0006](0006-admin-ui.md))                                                              | On a stable base                                                  |

Step 2 may require a new, empty development database; the data in it would be lost unless exported first.

## 5. Not checked

- Lock queueing and the timeouts were not reproduced; a test with two connections would show both.
- `pg_stat_statements`, vacuum and bloat were not looked at; there is no real load.
- Figma's articles were read through a summarising tool and cover up to 2023-2024.
