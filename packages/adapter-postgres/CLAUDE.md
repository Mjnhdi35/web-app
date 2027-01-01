# packages/adapter-postgres

The PostgreSQL implementation of the adapter interface in `@web-app/database`; the only package that uses Knex and SQL.

- `src/index.ts`: the adapter. `migrate` runs in one transaction under an advisory lock, so instances that start together take turns (ADR 0016).
- `src/migrate/migrate.ts`: the list of system table migrations, recorded in `sys_migrations`, and the refusal of a database from an older, unreleased model. Never change a released migration: a change to `packages/metadata/bootstrap.json` needs a new one, and `migrate.test.ts` fails until it exists and pins the JSON files.
- `migrations/001-baseline.json`: the built table models of the first migration; a test pins it. A later migration writes its own DDL and records with the names spelled out, and `src/migrate/` imports only types (lint). `baseline.ts` reads the file with its own types and DDL, so do not point it at `src/schema/` or the models of `metadata`.
- `src/schema/`: `create-tables.ts` turns columns, constraints and indexes into DDL; `load-table.ts` reads one definition; `operations.ts` holds the reads, data checks, writes and DDL of a schema change.
- `src/records/`: `records.ts` reads and writes records (times come back with millisecond precision); `where.ts` turns a neutral condition into a parameterised query; `condition.ts` writes one as SQL.
- `src/errors.ts`: turns driver errors into neutral ones without their text.
- `src/testing/`: `testing.ts` makes a rolled-back database for tests of other packages, `scratch.ts` one for the built programs, `test-database.ts` gives each test worker its own.
- Tests that touch the database need `DATABASE_URL` in the shell and are skipped without it; `pnpm run verify` and CI fail then. Most work in a transaction that is rolled back.
