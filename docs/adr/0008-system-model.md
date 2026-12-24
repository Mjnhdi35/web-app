# 0008. System model: definitions, changes and execution

- Status: Proposed
- Date: 2026-12-24

Numbers 0004 to 0007 are reserved by [plan 0001](../plans/0001-foundation.md).

## Context

The requirements are in [v1.md](../requirements/v1.md). ADR 0003 makes the database the authority for definitions and requires stable IDs and a plan before every change.

## Where records are stored

| Option                           | For                                                      | Against                                                         |
| -------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------- |
| A. One real table per collection | Real types, constraints and indexes; readable without us | Changing definitions changes tables; limited to database limits |
| B. One table with a JSON column  | Adding a field is instant                                | Weak types and relations; indexes and constraints are hard      |
| C. Entity, attribute, value rows | Any shape without changing tables                        | Slow and complex queries; no real constraints                   |

Proposed: A.

## System tables

All names start with `sys_`, which collection names may not use. Every table has a UUID `id` unless stated.

| Table                     | Columns                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `sys_collections`         | `name` (unique), `created_at`, `updated_at`                                                                   |
| `sys_fields`              | `collection_id`, `name` (unique per collection), `type`, `required`, `is_unique`, `default_value`, `position` |
| `sys_relations`           | `field_id`, `target_collection_id`, `junction_collection_id` (many-to-many only), `on_delete`                 |
| `sys_indexes`             | `collection_id`, `name`, `is_unique`                                                                          |
| `sys_index_fields`        | `index_id`, `field_id`, `position` (no own `id`)                                                              |
| `sys_schema_state`        | one row: `version`                                                                                            |
| `sys_schema_changes`      | `base_version`, `status`, `plan`, `destructive`, `actor_id` (may be empty), `created_at`, `finished_at`       |
| `sys_schema_change_steps` | `change_id`, `position`, `operation`, `status`, `error`                                                       |

- A collection's table and a field's column carry the same names as the definitions, so a rename renames the real object and the data stays.
- `status` of a change is `planned`, `applying`, `applied` or `failed`.
- The lock that allows one change at a time belongs to the adapter; it is not a table.

## Changing definitions

1. Build a plan from the current version and the wanted definitions.
2. Show the steps and the data that would be lost.
3. Apply after confirmation when data is lost: take the lock, refuse if the version moved, run the steps, update the definitions, raise the version.
4. With transactional schema changes, steps and definitions commit together. Without, each step records its result.

## Executing operations

```text
request -> check against definitions -> neutral query -> (permission filter, later)
        -> adapter builds database query -> run -> shape result
```

- Definitions are cached with their version; an instance reloads when the version changes.
- A neutral query holds: collection, fields, filter tree, sort, page, relations to load.
- A write holds: collection, kind (create, update, delete), values, and IDs or a filter.
- The adapter declares what it supports: transactions, joins, transactional schema changes. The core refuses or works around what is missing, and never assumes it.

## Consequences

- The system tables change only through migration files; collection tables only through plans (ADR 0003).
- Two definitions of the same thing exist, ours and the database's own catalog. A manual change in the database can make them differ, so a check that reports differences is needed.

## To verify before accepting

- Each use case in the requirements against these tables.
- Applying U6 and U7 on a real PostgreSQL.
- Whether the same definitions and neutral query could be served by a document database.
