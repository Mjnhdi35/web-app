# Core restructure: metadata cache, data model and folders

- Status: The revision is built, as ADR 0022 says: each table, grant and endpoint is kept when first asked for, not one snapshot of all. The packages are those of ADR 0031.
- Date: 2026-12-30
- Decision record: [ADR 0022](../adr/0022-metadata-revision.md)

Where [0011](0011-flows-and-structures.md) differs, it holds: the metadata is one snapshot per revision, not caches filled and evicted item by item, and it replaces R1 and R2 of section 7.

## 1. Requirement

The owner's words (2026-12-30):

> "Hãy tối ưu lại cấu trúc dữ liệu, cơ sở dữ liệu. Chia folder, chia file, thiết kế lại kiến trúc system design"

(optimise the data structures and the database, split folders and files, redesign the system architecture).

Kept: the API (paths, bodies, status codes, error messages), one real table per user table, the boundary between core and adapters. The one change a caller can see is in section 2.3.

## 2. Model

### 2.1 What is wrong today

Counted from the code, not measured.

| Request                            | Reads of the database |
| ---------------------------------- | --------------------- |
| Public endpoint                    | about 5               |
| Signed-in user calling an endpoint | about 8               |
| User with a role reading `/data`   | about 9               |

Only table definitions are cached. Field ids, permissions and endpoints are read again for each request, in separate transactions, so one request can see two moments.

### 2.2 `sys_meta`: one revision for all metadata

| Table      | Columns besides `id` | Rows        |
| ---------- | -------------------- | ----------- |
| `sys_meta` | `revision` (bigint)  | Exactly one |

`revision` grows by one in the transaction of every write to definitions, permissions or endpoints, deleting a role included. Writes to users, sessions, tokens and records of user tables leave it alone.

### 2.3 Field options

`sys_field_options` is replaced by `sys_fields.options` (json, not null, default `{}`), with the keys `length`, `precision`, `scale`, `default`, `min`, `max`, `format`, `choices`, `label`, `widget`, `auto`. The core checks it against the type of the field, and refuses an unknown key. An absent `default` means no default.

Visible change: `/data/sys_field_options` answers 404, and records of `/data/sys_fields` carry `options`.

This reverses a ruling of [ADR 0013](../adr/0013-system-model-3nf.md) (a setting of some types is a key and value row).

### 2.4 Unchanged

All other system tables. Their keys, unique rules and indexes cover the lookups below. Tables for files, drafts and revisions are additions and are designed with their own milestones.

## 3. Contract

### 3.1 Request flow

```text
token -> adapter.identify(digest)      one read: principal and revision
      -> metadata.at(revision)         memory; loads what is missing in one snapshot
      -> access check                  memory
      -> data read or write            one read, plus 1 or 2 for each included relation
```

With a warm cache a request without relations reads twice, whoever calls. The administrator token and a stranger need no principal, only the revision.

### 3.2 Adapter operations

```ts
interface Identified {
  readonly revision: number;
  /** Undefined without a digest, and when it opens nothing. */
  readonly principal?: {
    readonly userId: number;
    readonly sessionId?: number;
    readonly roleId: number | null;
    readonly administrator: boolean;
  };
}

interface Adapter {
  identify(digest: string | undefined, now: string): Promise<Identified>;
}

// On SchemaWriter and RecordWriter: adds one, inside the transaction.
bumpRevision(): Promise<void>;
```

- An adapter with joins answers `identify` in one query; another may use several. The core assumes neither.
- `identify` refuses what `authenticate` refuses today: expired, disabled, unknown. `administrator` is true for a session only (ADR 0020).
- Metadata is written only where `capabilities.transactions` is true.

### 3.3 Metadata in the core

```ts
interface Metadata {
  at(revision: number): Snapshot;
  write<T>(work: (writer: MetadataWriter) => Promise<T>): Promise<T>; // bumps the revision
}

interface Snapshot {
  table(name: string): Promise<CompiledTable | undefined>;
  endpoint(name: string): Promise<CompiledEndpoint | undefined>;
  endpoints(): Promise<readonly CompiledEndpoint[]>;
}

interface CompiledTable {
  readonly definition: TableDefinition;
  grant(roleId: number, action: Action): GrantTemplate | undefined; // `$user` not yet filled in
}

interface CompiledEndpoint {
  readonly name: string;
  readonly table: string;
  readonly methods: ReadonlyMap<EndpointMethod, CompiledMethod>; // roles, fields, filter by name
}
```

- System table records get typed readers in `metadata/`; no `Number(row['id'])` outside it.
- A higher revision empties the cache. A lower one, from a slow request, does not: it loads and keeps nothing.
- A load reads the revision in its own snapshot and is kept only when the two are equal.
- At most 1000 tables and 1000 endpoints are kept, the longest unused leaving first. A name that is not found is not kept, so strangers cannot fill the cache.
- `write` is the only way to change metadata, so no caller can forget the revision.
- A change made by hand in the database is seen after a restart. Today a hand-made permission change is seen at once.

The API keeps answering 401, 403 and 404 as today, and the planner keeps refusing to delete or retype a field that a filter uses.

### 3.4 Shared rules

Field types, the value rules (`valueSchema`, `fits`, bounds) and the filter shape move to `@web-app/validation`, which `core`, `sdk` and `fields` already use. No new package.

## 4. Folders

```text
packages/validation/src/      parse.ts  field.ts  value.ts  filter.ts
packages/core/src/
  model/          types.ts  names.ts  build-table.ts  bootstrap.ts
  metadata/       records.ts  compile.ts  cache.ts  writer.ts
  records/query/  parse.ts  filter.ts  relations.ts  find.ts
  records/write/  validate.ts  nested.ts  target.ts  write.ts
  schema-change/  plan.ts  apply.ts  draft.ts  table.ts  field.ts  relation.ts  index.ts
  access/         access.ts  grant.ts
  identity/       auth.ts  users.ts  roles.ts  passwords.ts  secrets.ts
  endpoints/      manage.ts  call.ts  published.ts
  kernel/         kernel.ts  registry.ts  modules.ts
  ports/          adapter.ts  errors.ts
packages/adapter-postgres/src/
  records/  metadata/  identity/  ddl/ (operations, checks, create-tables)  migrate/
apps/web/components/  content/  model/  access/  endpoints/
```

Each kind of schema change is one handler, so the compiler refuses a kind without all three parts:

```ts
interface ChangeHandler<C extends Change> {
  plan(draft: Draft, change: C): Promise<Step>;
  apply(writer: MetadataWriter, change: C): Promise<void>;
}
const handlers: { [K in Change['kind']]: ChangeHandler<Extract<Change, { kind: K }>> };
```

`draft.ts` holds the simulated tables that later steps of one plan see. The kernel and the registry stay ([ADR 0015](../adr/0015-kernel.md)); `apps/api` keeps building them with `awilix` ([0012](0012-startup-to-request.md), section 3.5). `apps/web` keeps the Next.js layout.

## 5. Constraints

| Constraint                 | How                                                          |
| -------------------------- | ------------------------------------------------------------ |
| No SQL in core             | The new operations are neutral                               |
| Declared capabilities      | `identify` needs no joins; metadata writes need transactions |
| No content change at start | Only system table migrations                                 |
| Preview for lost data      | The planner is moved, not changed                            |

## 6. Migrations

| Migration           | Does                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `009-meta-revision` | Adds `sys_meta` with one row                                        |
| `010-field-options` | Adds `options`, fills it from `sys_field_options`, drops that table |

Both keep the data. Back up first. Joining all migrations into one baseline before the first release is possible and deletes development databases; it is not part of this design.

## 7. Order of work

One branch and pull request each, with the existing API tests unchanged unless the row says otherwise.

| #   | Slice                                                  | Done when                                                                         |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| R0  | Run `benchmark` and record it                          | Numbers are in the plan                                                           |
| R1  | Typed metadata readers and `write`; `009`              | Every metadata write raises the revision                                          |
| R2  | `identify`, compiled cache                             | A warm request without relations calls the adapter twice; revocation is immediate |
| R3  | Shared rules to `validation`                           | `core`, `sdk` and `fields` hold no copy                                           |
| R4  | `schema-change/` handlers                              | Planner and apply tests pass                                                      |
| R5  | `records/`, `identity/`, `endpoints/`, adapter folders | No `records` to `schema-change` import                                            |
| R6  | `options` column; `010`                                | Migration test keeps every option; system table tests updated                     |
| R7  | Group web components                                   | Build passes                                                                      |

A slice is undone by reverting its commit, except R1 and R6: their migrations only go forward.

## 8. Rejected

| Alternative                       | Why not                                                   |
| --------------------------------- | --------------------------------------------------------- |
| Rewrite the core                  | Loses tested behaviour; nothing usable for a long time    |
| Cache with a time to live         | A revoked permission keeps working until it runs out      |
| `LISTEN` and `NOTIFY`             | PostgreSQL only; a lost message leaves a stale permission |
| Load all metadata at start        | System tables may be large (ADR 0008)                     |
| One revision per table            | Endpoints and roles span tables; more places to forget    |
| A new `contracts` package         | `validation` already is the shared place                  |
| `features/` folders in `apps/web` | Leaves the Next.js layout the app follows                 |

A change to any metadata empties the whole cache. Metadata changes are rare next to requests; if that stops being true, this is the first thing to revisit.

## 9. Test ideas

- Revoking a grant, removing an endpoint method or deleting a role refuses the very next request, in a second instance too.
- A request with an older revision does not empty or fill the cache.
- A load that meets a newer revision is used and not kept.
- Unknown endpoint names do not grow the cache.
- A write that fails leaves the revision as it was.
- `identify`: expired, disabled, unknown, machine token of an administrator user.
- `010`: every option of every type survives, `default` of `false`, `0`, `""` and JSON `null` included.
- A spy adapter counts the calls of one request.

## 10. Not checked

- The read counts in section 2.1 were not measured.
- `planner.ts` was read in parts; `draft.ts` may need another cut when R4 starts.
- Whether `default: null` differs from no default anywhere today must be settled in R6.
