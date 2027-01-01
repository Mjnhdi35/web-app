# packages

The server packages hold no SQL and import no adapter, Knex or driver (ADR 0005). Each answers one question and depends only on lower layers (ADR 0031); `scripts/layers.ts` holds the order and its test fails on a break. Other code sees only what `src/index.ts` of a package names: add a name there with its first caller. `adapter-postgres`, `sdk` and `ui` have a `CLAUDE.md` of their own.

A new package is `package.json`, two `tsconfig` files of one line, and a place in `scripts/layers.ts`.

From the lowest layer up:

- `structures`: data arranged and searched in memory. `flow-control`: how much runs at once, and when again. Neither knows a word of ours. `validation`: the only way into zod, the field types and what a value may be.
- `model`: tables, fields, relations and filters. `filter.ts` is the neutral condition tree, stored with column ids, with SQL null rules and one `fold` over it; `column-types.ts` says which type changes keep the stored values, and a test compares it with PostgreSQL; `errors.ts` holds the errors adapters and the server raise.
- `database`: the interface an adapter implements. Add an operation with its first caller.
- `metadata`: `bootstrap.json` describes the system tables, including themselves (ADR 0013). `buildTable` is the one path from records to a definition. `cache.ts` keeps definitions per table, bounded, checked against the version at most every 2 seconds (requirement N6 allows 5); requests that miss one together share the load.
- `access`: what a caller may do with a table (ADR 0011), and roles. A caller is `administrator`, `anonymous` (no right of its own) or a signed-in principal, and is always passed: nothing defaults to full access. `secrets.ts` hides the hash and digest columns.
- `records`: `ModelService` serves one table; a subclass holds only what its table adds and may not skip the access check. Reading is `query.ts`, with `resolve-filter.ts`, `read-tree.ts` and `read-records.ts` (one read per relation, limits of requirement N2). Writing is `write.ts`, with `drafts.ts`, `inserts.ts`, `targets.ts` and `unchanged.ts`; hooks run inside the transaction. `registry.ts` maps a table to its model class and its hooks, which run on writes of developer tables only.
- `identity`: users, sessions, tokens and passwords (scrypt).
- `endpoints`: ADR 0014. A method of an endpoint is the whole grant, so it is turned into an access check and never adds the caller's table permissions; public is `get` or `post` only.
- `schema-change`: what can be asked for, its plan with a cost per step, and its steps, with one file per kind in `kinds/`. A plan is rebuilt under the lock before it runs; a failed one is rolled back and recorded.
- `kernel`: runs modules through `register`, `bootstrap` and `destroy` in the order of `needs` (ADR 0015), and knows none by name. The modules every installation has are in `apps/api/src/modules.ts`.

A service built by the API container takes its dependencies by name: the object the container gives builds whatever is read from it, so never spread it.
