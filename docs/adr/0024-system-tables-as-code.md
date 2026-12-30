# 0024. System table definitions come from code; models are built once through DI

- Status: Proposed
- Date: 2026-12-30

## Context

The owner asked to optimise from the database to Node.js, from the start of the process. System tables are read like developer tables, although their shape is fixed by the code. The design is [0012](../design/0012-startup-to-request.md).

## Decision

- Definitions of system tables are built from `bootstrap.json` at start and not read from the database. `sys_users`, which developers extend, is part of the metadata snapshot.
- Queries, writes, models and repositories are classes, built once by `awilix` and given their dependencies by name. The kernel, registry and model classes of [ADR 0015](0015-kernel.md) stay; a model takes the table as an argument.
- The adapter sets a pool limit and timeouts, and reads a single statement without an explicit transaction.

## Consequences

- A start and a request ask the database a fixed, small number of questions.
- A system table that differs from `bootstrap.json` is not noticed at run time; migrations are the guarantee.
- A module still adds a model class for a table; it is built once, not per request.
