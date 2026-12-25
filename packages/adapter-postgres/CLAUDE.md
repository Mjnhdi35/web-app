# packages/adapter-postgres

The PostgreSQL implementation of the adapter interface in `@web-app/core`; the only package that uses Knex and SQL.

- `src/bootstrap.ts` creates the system tables, `src/load-table.ts` reads one table definition, `src/index.ts` is the adapter.
- Tests that touch the database need `DATABASE_URL` in the shell and are skipped without it, except in CI, where the run fails. Each one works in a transaction that is rolled back.
