# packages/core

Database-neutral code. It holds no SQL and imports no adapter, Knex or driver (ADR 0005, lint enforces the imports).

- `bootstrap.json`: the records that describe the system tables, including themselves (ADR 0013).
- `src/kernel/`: the life cycle (ADR 0015). `kernel.ts` runs modules through `register`, `bootstrap` and `destroy` in the order of `needs`; `modules.ts` holds the `database` and `models` modules; `registry.ts` maps a table to its model class and its hooks (`records/hooks.ts`), which run on writes of developer tables only. `register` must not reach the database; only the `database` module migrates, and only when told to (ADR 0016).
- `src/records/model.ts`: `ModelService` serves one table. A subclass holds only what its table adds (`UsersModel`) and may not skip the access check.
- `src/records/`: `query.ts` (fields, filters, sorting, pages and relations, with the limits of requirement N2; one read per relation, so no join is needed), `write.ts` (creates, updates and deletes with field errors, nested creates and hooks inside the transaction), `filter.ts` (the neutral condition tree, stored with column ids, with SQL null rules).
- `src/services/`: one class per use case group. `record.ts` hands each call to the model of the table; `user.ts` is the users' model; `auth.ts`, `change.ts`, `definition.ts`, `role.ts`, `endpoint.ts` (ADR 0014: a method of an endpoint is the whole grant, so it is turned into an access check and never adds the caller's table permissions; public is `get` or `post` only).
- `src/schema/`: `types.ts` builds the model from records and checks them (`buildTable` is the one path from records to a definition); `cache.ts` keeps definitions per table, bounded, checked against the version at most every 2 seconds (requirement N6 allows 5); `system-model.ts` reads `bootstrap.json`; `column-types.ts` says which type changes keep the stored values, and a test compares it with PostgreSQL; `names.ts` finds fields and relations by name. The field types and what a value may be are in `@web-app/validation`.
- `src/changes/`: the changes that can be asked for, the planner that gives each step a cost, and apply. A plan is rebuilt under the lock before it runs; a failed one is rolled back and recorded.
- `src/security/`: `access.ts` and `access-check.ts` (what a caller may do with a table, ADR 0011), `passwords.ts` (scrypt), `secrets.ts` hides the hash and digest columns. `queries` and `writer` require `access`: nothing defaults to full access. A caller is `administrator`, `anonymous` (no right of its own) or a signed-in principal, and is always passed.
- `src/database/adapter.ts`: the interface an adapter implements. Add an operation with its first caller.
- `src/errors.ts`: the neutral errors adapters and the core raise.

A service built by the API container takes its dependencies by name: the object the container gives builds whatever is read from it, so never spread it.
