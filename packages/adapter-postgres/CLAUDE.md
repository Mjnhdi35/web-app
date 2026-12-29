# packages/adapter-postgres

The PostgreSQL implementation of the adapter interface in `@web-app/core`; the only package that uses Knex and SQL.

- `src/index.ts`: the adapter. `migrate` runs in one transaction under an advisory lock, so instances that start together take turns (ADR 0016).
- `src/migrate/migrate.ts`: the list of system table migrations, recorded in `sys_migrations`, and the refusal of a database from an older, unreleased model. Never change a released migration: a change to the core's `bootstrap.json` needs a new one, and `migrate.test.ts` fails until it exists and pins the JSON files.
- `migrations/*.json`: frozen copies of the model. A migration that adds system tables goes through `src/migrate/add-system-tables.ts`, because the ids in its JSON file only link its records and the database gives new ones. A change to an existing system table is code, as in `add-bounds.ts`; `widen-check.ts` widens what a system column may hold.
- `src/schema/`: `create-tables.ts` creates tables with their keys, checks and indexes; `load-table.ts` reads one definition; `operations.ts` holds the reads, data checks, writes and DDL of a schema change.
- `src/records/`: `records.ts` reads and writes records (times come back with millisecond precision); `where.ts` turns a neutral condition into a parameterised query; `condition.ts` writes one as SQL.
- `src/errors.ts`: turns driver errors into neutral ones without their text.
- `src/testing/`: `testing.ts` makes a rolled-back database for tests of other packages, `scratch.ts` one for the built programs, `test-database.ts` gives each test worker its own.
- Tests that touch the database need `DATABASE_URL` in the shell and are skipped without it; `pnpm run verify` and CI fail then. Most work in a transaction that is rolled back.
