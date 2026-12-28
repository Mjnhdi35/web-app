# 0013. System model in third normal form

- Status: Accepted by the owner on 2026-12-28.
- Date: 2026-12-28
- Supersedes: [ADR 0008](0008-system-model.md), and the model section of [ADR 0011](0011-roles-and-permissions.md).

## Context

The owner found the system model too complex and not effective, asked for a model in third normal form, and ruled what is stored as a table, a column or a key and value. The design is [0002](../design/0002-use-cases-and-model.md), approved on 2026-12-27. Today one fact can be written in three places: a unique column is a row in `sys_columns`, `sys_constraints` and `sys_constraint_columns`.

## Decision

The definitions stay in physical tables that describe every table, themselves included. A user table stays one real table (ADR 0008, option A). Changing definitions, executing operations and the lock are as in ADR 0008.

### Tables

All have an auto-number `id` as their only primary key.

| Table                   | Columns besides `id`                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `sys_tables`            | `name`, `description`, `version`, `is_system`                                                                       |
| `sys_fields`            | `table_id`, `name`, `position`, `type`, `nullable`, `is_unique`, `is_indexed`, `is_system`, `hidden`, `description` |
| `sys_field_options`     | `field_id`, `key` (`length`, `precision`, `scale`, `default`), `value`                                              |
| `sys_relations`         | `field_id`, `target_table_id`, `name`, `reverse_name`, `on_delete`                                                  |
| `sys_links`             | `near_relation_id`, `far_relation_id`, `name`                                                                       |
| `sys_indexes`           | `table_id`, `is_unique`                                                                                             |
| `sys_index_fields`      | `index_id`, `field_id`, `position`, `descending`                                                                    |
| `sys_checks`            | `table_id`, `condition`                                                                                             |
| `sys_changes`           | `actor_id`, `base_change_id`, `request`, `status`, `error`, `created_at`, `finished_at`                             |
| `sys_change_steps`      | `change_id`, `position`, `operation`, `cost`, `loses_data`, `status`, `error`                                       |
| `sys_users`             | `email`, `password_hash`, `disabled`, `role_id`, `failed_sign_ins`, `locked_until`                                  |
| `sys_sessions`          | `user_id`, `token_digest`, `expires_at`                                                                             |
| `sys_tokens`            | `user_id`, `name`, `token_digest`, `expires_at`                                                                     |
| `sys_roles`             | `name`, `description`                                                                                               |
| `sys_permissions`       | `role_id`, `table_id`, `action`, `filter`, `all_fields`                                                             |
| `sys_permission_fields` | `permission_id`, `field_id`                                                                                         |

Unique keys are those of design 0002, section 5. `sys_migrations` stays the migration runner's own table.

### Rules

- `id` of a user table is implicit: it has no field record.
- Names of constraints and indexes in the database are made from ids and not stored.
- A relation is a foreign key from one field to the `id` of a table.
- One field that is unique or indexed is a flag on the field. A rule or index over several fields, and a descending index, are records of `sys_indexes`. A unique index is a unique constraint.
- `condition` and `filter` are neutral filter trees that hold field ids.
- The schema version is the `id` of the last applied change.
- `sys_checks` is not in design 0002. It keeps the check constraints the program has today.
- The administrator is the token from the environment, as today. Keys are integer `id` only.
- A user has at most one role, now `sys_users.role_id`. The rules of ADR 0011 on enforcement do not change.

## What callers of the API see

| Stays                                    | Changes                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| Paths, request bodies and status codes   | Records read through `/data/sys_*`: names of tables and columns                    |
| Records of user tables                   | Records of `/schema/changes`: `request` and `base_change_id` replace the old ones  |
| The answer of `/schema/tables/:name`     | Version numbers grow with every recorded change, failed ones too, so they can jump |
| Plan, confirm, apply, one change at once | Constraint and index names in database errors and tools                            |

Also refused now: a second unique rule or a second index over the same single column, a unique index with a direction, and a description on the `id` column.

## Not chosen

- Reading definitions from the database catalog: the owner wants them stored in our tables.
- One table per definition with the rest as JSON: not in third normal form, and the owner refused it.
- Keeping the current tables: the duplication stays.

## Consequences

- Migrations 001 to 003 are rewritten, not converted, which needs an existing database to be deleted and made again. Nothing is released, so only development data is lost.
- Tests that describe the old system tables are rewritten.
- A composite foreign key cannot be defined.
- Loading a table still reads several tables: third normal form removes duplication, not joins.
- Ids inside `filter` and `condition` are not checked by the database, so the core checks them.

## Not verified

- CI has not run it. Steps S4b and S4c of [plan 0011](../plans/0011-restructure.md) tested it locally.
