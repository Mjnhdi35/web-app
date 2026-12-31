# 0011: Request flows and data structures

Status: F1 to F3 approved and written (2026-12-30), section 9; F4 and F5 proposed. Refines [0009](0009-core-restructure.md); where they differ, this one holds.

## 1. Requirement

The owner, 2026-12-30: "Nhưng tối ưu luồng chạy, và cấu trúc dữ liệu" (but optimise the execution flow and the data structures).

## 2. Found in the code

Counted from reading, not measured.

| #   | Where                                 | What happens                                                             | Cost                                                               |
| --- | ------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| P1  | `fits`, `valueSchema`                 | A new schema is built for every value checked                            | 1 000 records of 100 fields build 100 000 schemas                  |
| P2  | `problems`, `columnOf`, `relationOf`  | Fields are found by scanning an array                                    | records × fields² for a write                                      |
| P3  | `forbidden`, `narrowed`               | A table view and a set of names are built for every record               | Allocation per record                                              |
| P4  | `query.ts`, many to many              | For every record all links and all related records are scanned           | 1 000 records with 1 000 links: about 2 million steps per relation |
| P5  | `createWriter`                        | One `insert` statement per record, one after the other                   | 1 000 records are 1 000 round trips                                |
| P6  | `AccessCheck`, `resolve`, `published` | Grants, filters and endpoints are read and parsed again for each request | 0009, section 2.1; `published` grows with the number of endpoints  |
| P7  | `loadTable`                           | 11 queries for one table                                                 | After a change, that for every table touched                       |

Kept: relation columns are indexed when the relation is made; a page and its total are read in one snapshot; one statement per relation level, not per record.

## 3. One snapshot of the metadata

0009 loads and evicts definitions and endpoints one by one. Instead, all metadata of one revision is read at once and built into one immutable value. The number of queries is the number of system tables read, whatever the number of user tables.

```ts
export interface Snapshot {
  readonly revision: number;
  readonly tables: ReadonlyMap<string, CompiledTable>;
  readonly grants: ReadonlyMap<RoleId, ReadonlyMap<string, Grants>>;
  readonly endpoints: ReadonlyMap<string, CompiledEndpoint>;
}

export interface CompiledTable {
  readonly definition: TableDefinition;
  /** In field order, secrets left out. */
  readonly all: View;
  readonly fields: ReadonlyMap<string, CompiledField>;
  readonly relations: ReadonlyMap<string, RelationModel>;
  /** Tables whose records the database may change when records of this one are deleted. */
  readonly reaches: ReadonlySet<string>;
}

export interface CompiledField {
  readonly column: ColumnModel;
  /** Built once: type, length and the rules of the field. Undefined when the value is fine. */
  readonly problem: (value: unknown) => string | undefined;
}

/** What one grant shows of a table. Built once, shared by every request. */
export interface View {
  readonly table: CompiledTable;
  readonly names: ReadonlySet<string>;
  readonly ordered: readonly string[];
}

export interface CompiledGrant {
  readonly view: View;
  /** Puts the caller into the filter; the parsing is already done. */
  readonly filter: ((userId: number | undefined) => Filter) | undefined;
}
export type Grants = Partial<Record<Action, CompiledGrant>>;

export interface CompiledEndpoint {
  readonly table: CompiledTable;
  readonly methods: ReadonlyMap<
    EndpointMethod,
    CompiledGrant & {
      readonly isPublic: boolean;
      readonly roles: ReadonlySet<RoleId>;
    }
  >;
}
```

- A snapshot is never edited. A newer revision builds a new one and replaces the reference; a request keeps the one it started with.
- Requests that find the revision changed share one load.
- Holding everything takes more memory than loading on demand. The limit of 1 000 tables stays; above it the start is refused with that reason. Memory was not measured.
- A record that cannot be compiled fails the load, and the previous snapshot is not used in its place: an old snapshot could hold a withdrawn grant.

## 4. Flows

### 4.1 Read

1. `identify`: principal and revision. One query.
2. `snapshot(revision)`: from memory.
3. `plan(snapshot, caller, query)`: checks the query and returns the statements to run. No database access and no promise, so it is tested without one.
4. `run(plan)`: one read transaction.
5. `assemble(plan, rows)`: one pass per level.

`Access` becomes synchronous: `(table, action) => CompiledGrant`, throwing `forbidden`.

Assembly of many to many, replacing the two scans of P4:

```ts
const linked = new Map<number, Set<number>>(); // record id -> related ids
for (const link of links) addTo(linked, link[column], link[targetColumn]);
for (const [id, record] of found) position.set(id, record); // already in id order
for (const parent of result) {
  const ids = [...(linked.get(parent.id) ?? [])].sort((a, b) => a - b);
  parent.shaped[name] = ids.flatMap((id) => position.get(id) ?? []);
}
```

The order of related records stays by id. The cost follows the number of links.

### 4.2 Write

1. `identify`, `snapshot`.
2. Check every record and nested record with the compiled fields. All problems are reported together, as now.
3. One transaction. Records are inserted level by level: the `before` hooks of a level, one statement per table, then its `after` hooks.
4. Check the grant filter on what was written.
5. After the commit, renew the data versions of the table and of `reaches` (0010).

```ts
interface RecordWriter {
  /** Ids in the order of the rows. An absent key takes the default of its column. */
  insertMany(table: TableDefinition, rows: readonly Row[]): Promise<readonly number[]>;
}
```

- The adapter splits a statement so that rows × columns stays under the parameter limit of the driver.
- A refused statement does not say which record. The adapter goes back to a savepoint and inserts that part one by one, so the error keeps its path (`3.email`).
- Change in behaviour: an `after` hook runs when its whole level is inserted, not right after its own record. No module of this repository registers hooks today; to be confirmed in the slice.

## 5. Data in the database

The system tables keep their shape, apart from 0009 (`sys_meta`, `sys_fields.options`). With the snapshot, metadata is read whole and rarely, so no index is added for it. No change to user tables.

## 6. Slices, in order

| Slice | Content                                                    | Needs   | Done when                                                                        |
| ----- | ---------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- |
| F1    | `CompiledTable` and `View`; checks built once (P1–P3)      | nothing | Existing tests pass unchanged                                                    |
| F2    | Assembly by maps (P4)                                      | nothing | Same answers, order included                                                     |
| F3    | `insertMany` (P5)                                          | F1      | Error paths as before; a batch over the parameter limit works                    |
| F4    | Revision and snapshot (P6, P7); replaces R1 and R2 of 0009 | F1      | A warm read without relations is 2 queries; a withdrawn grant is refused at once |
| F5    | Synchronous plan, run, assemble                            | F4      | `plan` is tested without a database                                              |

F1 to F3 need no migration and no new dependency. `benchmark` gets a case for a write of 1 000 records and one for a many-to-many read, run before F1 and after each slice. Redis (0010) comes after F4.

## 7. Rejected

- Loading per table and evicting by use: more code and more queries, for a saving that matters only with very many tables.
- Editing the snapshot in place after a write: a request could see half a change.
- `COPY` for inserts: faster for much larger writes than the limit of 1 000 records, and it returns no ids.

## 8. Test ideas

- A check built once gives the same answer as before for every column type.
- Many to many: no links, a link to a record the filter hides, two parents sharing a record.
- `insertMany`: rows with different keys, a duplicate in the middle of a batch.
- Snapshot: two requests at one new revision load once; a failed load is retried.

## 9. F1 to F3 as written

- F1 is smaller than section 3: `schema/names.ts` (fields and relations by name) and one schema per column in `column-types.ts`. `CompiledTable` and `View` come with the snapshot in F4.
- With nested records, the refused record reported first follows the order of insertion: level by level.

`pnpm --filter @web-app/api benchmark 100000`, one run each on the development machine:

| Case                                              | Before        | After         |
| ------------------------------------------------- | ------------- | ------------- |
| Filling 100 000 records                           | 93.3 s        | 2.1 s         |
| Write of 1 000 records, p50                       | 908 ms        | 22 ms         |
| 1 000 records with a many-to-many relation, p50   | 24.8 ms       | 10.3 ms       |
| Page sorted, page filtered, one record by id, p50 | 2.5 to 3.0 ms | 2.6 to 3.0 ms |

Concurrent load was not measured.
