# 0008. System model: definitions, changes and execution

- Status: Superseded by [ADR 0013](0013-system-model-3nf.md) on 2026-12-28; option A, execution and the lock still hold.
- Date: 2026-12-25

Numbers 0004, 0006 and 0007 are reserved by plan 0001.

## Context

The requirements are in [v1.md](../requirements/v1.md). ADR 0003 makes the database the authority for definitions and requires stable IDs and a plan before every change. The decisions of plan 0004 are the starting point here.

## Where records are stored

| Option                           | For                                                      | Against                                                         |
| -------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------- |
| A. One real table per user table | Real types, constraints and indexes; readable without us | Changing definitions changes tables; limited to database limits |
| B. One table with a JSON column  | Adding a column is instant                               | Weak types and relations; indexes and constraints are hard      |
| C. Entity, attribute, value rows | Any shape without changing tables                        | Slow and complex queries; no real constraints                   |

Decision: A. We store and maintain the definitions; the database catalog is read only to detect drift.

## System tables

System tables are described by records, including their own, in `bootstrap.json`. Code has no class or column list per table. The fixed part is the two root table names, the keys needed to read them, and the value types.

All names start with `sys_`, which user tables may not use. Every table has an auto-number `id`.

| Table                     | Columns besides `id`                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sys_tables`              | `name` (unique), `description`                                                                                                                      |
| `sys_columns`             | `table_id`, `name` (unique per table), `position`, `type`, `length`, `precision`, `scale`, `nullable`, `default_value`, `generation`, `description` |
| `sys_constraints`         | `table_id`, `name`, `kind`, `referenced_table_id`, `on_delete`, `condition`                                                                         |
| `sys_constraint_columns`  | `constraint_id`, `column_id`, `referenced_column_id`, `position`                                                                                    |
| `sys_relations`           | `table_id`, `name` (unique per table), `constraint_id`, `direction`, `through_constraint_id`                                                        |
| `sys_indexes`             | `table_id`, `name`, `is_unique`                                                                                                                     |
| `sys_index_columns`       | `index_id`, `column_id`, `position`, `descending`                                                                                                   |
| `sys_schema_state`        | `table_id` (empty for the whole schema), `version`                                                                                                  |
| `sys_schema_changes`      | `base_version`, `status`, `plan`, `destructive`, `actor_id` (may be empty), `created_at`, `finished_at`                                             |
| `sys_schema_change_steps` | `change_id`, `position`, `operation`, `status`, `error`                                                                                             |

- A column record holds facts about the column only. `generation` says how the database fills it (for example an auto number).
- `kind` is `primary_key`, `unique`, `foreign_key` or `check`. `referenced_table_id`, `referenced_column_id` and `on_delete` apply to foreign keys, `condition` to checks.
- A check `condition` is a neutral filter tree stored as JSON, never SQL.
- A relation record gives a foreign key a name in one `direction`. `through_constraint_id` is the second foreign key of a junction table, for many-to-many.
- A user table and its columns carry the same names as their definitions, so a rename renames the real object and the data stays.
- `status` of a change is `planned`, `applying`, `applied` or `failed`.
- The lock that allows one change at a time belongs to the adapter; it is not a table.

## Changing definitions

1. Build a plan from the current version and the wanted definitions.
2. Show the steps, the data that would be lost, and for each step whether it is instant, scans or rewrites the table.
3. Apply, after confirmation when data is lost: take the lock, refuse if the version moved, run the steps, update the records, raise the version of the schema and of each changed table.
4. With transactional schema changes, steps and records commit together. Without, each step records its result.

## Executing operations

```text
request -> check against definitions -> neutral query -> (permission filter, later)
        -> adapter builds database query -> run -> shape result
```

- A definition is loaded per table through indexes, because system tables may hold millions of rows. It is cached with a bounded size and dropped only when that table's version changes.
- A neutral query holds: table, columns, filter tree, sort, page, relations to load.
- A write holds: table, kind (create, update, delete), values, and IDs or a filter.

## Consequences

- The system tables change only through migration files; user tables only through plans (ADR 0003).
- Two definitions of the same thing exist, ours and the database's own catalog. A manual change in the database can make them differ, so a check that reports differences is needed.
- Auto-number IDs are stable inside one database, not across databases: two environments can give the same number to different objects. How a snapshot matches objects (ADR 0003, decision 2) must be decided before schema snapshots are built (plan 0004, T18).

## Not verified

- The use cases have not been run against these tables; plan 0004 tasks T5 to T11 turn them into tests. A fault found there returns to this decision.
- Whether the same definitions and neutral query could be served by a document database.
