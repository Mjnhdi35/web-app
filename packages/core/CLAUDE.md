# packages/core

Database-neutral code. It holds no SQL and imports no adapter, Knex or driver (ADR 0005, lint enforces the imports).

- `bootstrap.json`: the records that describe the system tables, including themselves (ADR 0008).
- `src/schema.ts`: builds the model from records and checks them. The fixed knowledge is the system table names, the record keys and the value types; `buildTable` is the one path from records to a definition.
- `src/filter.ts`: the neutral condition tree, stored with column ids, and its evaluation with SQL null rules.
- `src/system-model.ts`: reads `bootstrap.json`.
- `src/definition-cache.ts`: definitions cached per table, bounded, checked against the table's version at most every 2 seconds (requirement N6 allows 5).
- `src/changes.ts`: the changes that can be asked for, validated on entry. `src/planner.ts` checks them against definitions and data and gives each step a cost; `src/apply.ts` runs them; `src/schema-changes.ts` is the service. A plan is rebuilt under the lock before it runs; a failed one is rolled back and recorded. Before that rebuild the changed tables are locked, and no relation may reach a `sys_` table.
- `src/catalog.ts`: reads table descriptions and the change history.
- `src/column-types.ts`: which type changes keep the stored values. A test compares it with PostgreSQL.
- `src/errors.ts`: the neutral errors adapters and the core raise.
- `src/writes.ts`: creates, updates and deletes records, with field errors, nested one-to-many creates and hooks inside the transaction. Writes take definitions from the cache.
- `src/queries.ts`: fields, filters (also on related records), sorting, pages and relations, with the limits of requirement N2. Relations are loaded with one read each, so no join is needed.
- `src/auth.ts`: users, sessions and machine tokens (ADR 0006); `src/passwords.ts` hashes with scrypt. `src/secrets.ts` hides the `_hash` and `_digest` columns of system tables from queries.
- `src/access.ts`: what a caller may do with a table (ADR 0011). `src/roles.ts`: roles, their permissions and the access they give. Permissions are enforced in `queries.ts` and `writes.ts`, whose `access` argument defaults to `everything`, so a caller acting for a user must pass theirs.
- `src/adapter.ts`: the interface an adapter implements. Add an operation with its first caller.
