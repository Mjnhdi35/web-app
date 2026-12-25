# packages/adapter-postgres

The PostgreSQL implementation of the adapter interface in `@web-app/core`; the only package that uses Knex and SQL.

- `src/migrate.ts` runs the system table migrations and records them in `sys_migrations`. Migration 001 reads `migrations/001-system-tables.json`, a frozen copy of the model. Never change a released migration: a change to the core's `bootstrap.json` needs a new one, and `migrate.test.ts` fails until it exists. A killed run can leave `sys_migrations_lock` set.
- `src/bootstrap.ts` creates tables with their keys, checks and indexes; `src/condition.ts` writes a neutral condition as SQL; `src/load-table.ts` reads one table definition; `src/schema-operations.ts` holds the reads, data checks, writes and DDL of a schema change; `src/errors.ts` turns driver errors into neutral ones without their text; `src/records.ts` reads and writes records (times come back with millisecond precision) and `src/where.ts` turns a neutral condition into a parameterised query; `src/index.ts` is the adapter; `src/testing.ts` makes a rolled-back database for tests of other packages.
- Tests that touch the database need `DATABASE_URL` in the shell and are skipped without it; `pnpm run verify` and CI fail then. Each one works in a transaction that is rolled back; test files run one at a time because schema changes share one lock.
