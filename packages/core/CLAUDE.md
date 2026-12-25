# packages/core

Database-neutral code. It holds no SQL and imports no adapter, Knex or driver (ADR 0005, lint enforces the imports).

- `bootstrap.json`: the records that describe the system tables, including themselves (ADR 0008).
- `src/schema.ts`: builds the model from records and checks them. The only fixed knowledge is the two root table names, the record keys and the value types.
- `src/system-model.ts`: reads `bootstrap.json`.
- `src/adapter.ts`: the interface an adapter implements. Add an operation with its first caller.
