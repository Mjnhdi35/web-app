# packages/core

Database-neutral code. It holds no SQL and imports no adapter, Knex or driver (ADR 0005, lint enforces the imports).

- `bootstrap.json`: the records that describe the system tables, including themselves (ADR 0008).
- `src/schema.ts`: builds the model from records and checks them. The fixed knowledge is the system table names, the record keys and the value types; `buildTable` is the one path from records to a definition.
- `src/filter.ts`: the neutral condition tree, stored with column ids, and its evaluation with SQL null rules.
- `src/system-model.ts`: reads `bootstrap.json`.
- `src/definition-cache.ts`: definitions cached per table, bounded, checked against the table's version at most every 2 seconds (requirement N6 allows 5).
- `src/schema-changes.ts`: plans and applies changes to user tables. A plan is rebuilt under the lock before it runs; a failed one is rolled back and recorded.
- `src/errors.ts`: the neutral errors adapters and the core raise.
- `src/adapter.ts`: the interface an adapter implements. Add an operation with its first caller.
