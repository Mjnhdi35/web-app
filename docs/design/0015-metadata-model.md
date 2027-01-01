# Metadata model: table names, columns and one definition for the whole project

- Status: Direction approved by the owner on 2026-12-31; nothing is built. The names, limits and slices are the designer's proposal.
- Date: 2026-12-31
- Decision record: [ADR 0026](../adr/0026-metadata-model.md)

## 1. Requirement

The owner, 2026-12-31:

> "Staff hãy sửa lại model db từ naming table, đến cấu trúc dữ liệu trong hệ quản trị cơ sở dữ liệu"

(rework the database model, from table naming to the data structures in the database.)

> "Không để schema riêng. Sau này ta hỗ trợ nhiều hệ db mà. Thay đổi ở đây là ví dụ table metadata thay đổi như thêm cột, hay sửa cột nào đó á để cho cả dự án dùng"

(no separate schema, we will support several database systems later. The change meant here is in the metadata tables, such as adding or altering a column, for the whole project to use.)

> "Thay đổi toàn app mà nên không sợ. Ta dang thử nghiệm và tối ưu"

(the change is app-wide, do not be afraid; we are experimenting and optimising.)

> "Tiếp tục tôi duyệt, nhưng nên thay đổi nhỏ từng phần"

(continue, I approve, but change in small parts.)

So: system tables stay beside the developer's tables, told apart by `sys_`; the model uses nothing only one database has; a column change in a metadata table reaches `core`, the adapter, the API, the SDK and the admin; callers may break; each part is small and leaves the app working.

## 2. Model

### 2.1 Tables

| Today               | New                       | Why                            |
| ------------------- | ------------------------- | ------------------------------ |
| `sys_links`         | `sys_many_to_many`        | "link" does not say what it is |
| `sys_changes`       | `sys_schema_changes`      | changes of what                |
| `sys_change_steps`  | `sys_schema_change_steps` | same                           |
| `sys_tokens`        | `sys_api_tokens`          | sessions hold tokens too       |
| `sys_field_options` | removed                   | becomes `sys_fields.options`   |

The other tables keep their names.

### 2.2 Booleans: one name everywhere

A boolean that says what something is starts with `is_`, and has the same name in the database, in `core`, in requests and answers of the API, in the SDK and in the admin.

| Today           | New                | Where it shows                                        |
| --------------- | ------------------ | ----------------------------------------------------- |
| `nullable`      | `is_nullable`      | `sys_fields`, column requests and descriptions        |
| `unique`        | `is_unique`        | column and index requests and descriptions            |
| `hidden`        | `is_hidden`        | `sys_fields`, column descriptions                     |
| `system`        | `is_system`        | column descriptions; `sys_tables` already uses it     |
| `disabled`      | `is_disabled`      | `sys_users`, users API, `/auth/me`                    |
| `administrator` | `is_administrator` | `sys_roles`, roles API, `/auth/me`                    |
| `public`        | `is_public`        | endpoint requests and answers; already stored as such |

Unchanged: `identity`, `descending`, `all_fields`, `loses_data`, and words that ask for an action, such as `confirm`. The administrator token and the `Caller` named `administrator` are not columns and keep their names.

### 2.3 Other columns

| Table                                                                     | Change                                                            | Used by                              |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------ |
| `sys_fields`                                                              | add `options` json, default `{}`                                  | validation, forms, adapter           |
| `sys_many_to_many`                                                        | `near_relation_id`, `far_relation_id` become `source_`, `target_` | core                                 |
| `sys_schema_changes`                                                      | `actor_id` becomes a relation to `sys_users`, set null            | history                              |
| `sys_schema_changes`                                                      | `base_change_id` becomes a relation to itself, no action          | history                              |
| `sys_tables`                                                              | add `label` string(100), null                                     | admin menus and titles               |
| `sys_tables`                                                              | add `display_field_id` integer, null, **without a foreign key**   | naming a record in a relation picker |
| `sys_tables`, `sys_users`, `sys_roles`, `sys_api_tokens`, `sys_endpoints` | add `created_at`, `updated_at` datetime                           | admin lists                          |

- `display_field_id` with a foreign key would make `sys_tables` and `sys_fields` refer to each other. The core clears it when the field is dropped, as it already checks field ids in filters.
- `created_at` and `updated_at` are set by the core, so every adapter behaves alike. On `sys_users`, `updated_at` moves when an administrator changes the user or the password changes, not for a sign-in or a failed one.
- `options` holds `length`, `precision`, `scale`, `default`, `min`, `max`, `format`, `choices`, `label`, `widget`, `auto` ([design 0009](0009-core-restructure.md), section 2.3). An absent key means not set. A new setting then needs no migration.

### 2.4 Unchanged

One real table per developer table; integer `id`; neutral column types; names of constraints and indexes made from ids.

## 3. Contract

### 3.1 Migrations do not use the current core

Today migration `001` parses its frozen JSON with `parseSchema` of the current core, and `008` reads definitions back with `loadTable`. A column the parser requires breaks them: with `is_system` removed from the file, parsing fails with `sys_tables field.is_system: expected boolean, received undefined`.

- One baseline, `001-baseline`, replaces `001` to `008`. Its JSON holds built table models (columns, constraints, indexes, rows), which `createSystemTables` takes as they are.
- A later migration writes its own DDL and its own inserts and updates of records, with names written out.
- The migration folder imports only types from `@web-app/core`; a lint rule holds it.

The adapter's own helpers (`sqlType`, `conditionSql`) are still shared: they belong to the adapter.

### 3.2 One definition of each metadata record

`@web-app/validation` gains one schema and type for each metadata record, such as `sysField`. `core` parses and writes records through them and `apps/web` types what it reads with them.

- A test compares name, type and nullability of every schema key with the fields `bootstrap.json` describes.
- The schema of `sys_users` accepts other keys: developers add fields to that table.
- `bootstrap.json` stays the model the database is made from ([ADR 0013](../adr/0013-system-model-3nf.md)).

The adapter interface keeps its operations; `ColumnModel` takes the new boolean names.

## 4. API

| Call                       | Change                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| requests and answers       | the names of section 2.2                                                                 |
| `GET /schema/tables/:name` | also answers `label`, `displayColumn`                                                    |
| schema change `describe`   | also takes `label` and `displayColumn` without a `column`; null removes; one is required |
| `/data/sys_*`              | new table and column names; `/data/sys_field_options` answers 404                        |

Refused:

| Input                                                                                      | Answer                         |
| ------------------------------------------------------------------------------------------ | ------------------------------ |
| an old boolean name                                                                        | `ValidationError`, unknown key |
| `displayColumn` that is not a column of the table, is hidden, or is not `string` or `text` | `SchemaError` `invalid`        |
| `label` empty or over 100 characters                                                       | `ValidationError`              |
| a developer field on `sys_users` named like a system column                                | `SchemaError` `conflict`       |

## 5. Constraints

| Constraint               | How                                                             |
| ------------------------ | --------------------------------------------------------------- |
| No SQL in core           | Only neutral types and relations                                |
| Several database systems | No schema namespace, trigger, database default or partial index |
| Declared capabilities    | Nothing new is assumed                                          |
| Schema change at start   | System tables only (ADR 0016)                                   |
| Preview for lost data    | Developer tables are not touched                                |

## 6. Data

Only slice 1 needs an empty database: **every record of a development database is lost** unless exported first, and `refuseOlderModel` refuses one whose history holds `001-system-tables`. Every later slice adds a forward migration that keeps the data. A release has not happened, so no other database exists.

## 7. Slices

One branch and pull request each, in this order. After each, the app works end to end. The baseline JSON of slice 1 is generated data and will pass 400 lines.

| #   | Slice                                                             | Migration | Done when                                                       |
| --- | ----------------------------------------------------------------- | --------- | --------------------------------------------------------------- |
| 1   | Baseline; migrations independent of the core                      | `001` new | Same model as today on an empty database; an old one is refused |
| 2   | Record schemas for tables, fields, relations, indexes             | none      | The comparison test passes; API tests unchanged                 |
| 3   | Record schemas for users, access, endpoints, history              | none      | Same                                                            |
| 4   | Rename `sys_schema_changes`, `_steps`                             | yes       | History reads under the new names                               |
| 5   | Rename `sys_api_tokens`, `sys_many_to_many`                       | yes       | Tokens and many-to-many relations still work                    |
| 6   | `is_disabled`, `is_administrator`                                 | yes       | API, SDK and admin use only the new names                       |
| 7   | `is_nullable`, `is_unique`, `is_hidden`, `is_system`, `is_public` | yes       | Same; an old name is refused                                    |
| 8   | `sys_fields.options`                                              | yes       | Every option survives the migration                             |
| 9   | Relations of schema changes                                       | yes       | Deleting a user keeps their changes                             |
| 10  | `created_at`, `updated_at`                                        | yes       | Each administrative write sets them                             |
| 11  | `label`, `display_field_id` in the API                            | yes       | Set and read through `describe`                                 |
| 12  | Admin shows labels and names related records                      | none      | A relation is picked by name                                    |

A slice without a migration is undone by reverting it. One with a migration is followed by a new migration.

## 8. Rejected

| Alternative                                    | Why not                                            |
| ---------------------------------------------- | -------------------------------------------------- |
| A separate database schema for `sys_`          | The owner refused it; not every database has one   |
| Old migrations kept, their parts frozen        | More code than a baseline, for unreleased versions |
| New names in the database, old ones in the API | One thing with two names                           |
| Generating migrations from the schemas         | A released migration must not move when code does  |
| A column per field setting                     | Every new setting is a migration                   |
| Database timestamps or triggers                | Behaviour would differ by adapter                  |

## 9. Test ideas

- No file of the migration folder imports a value from the core.
- A schema key of another type or nullability than `bootstrap.json` fails.
- Every option of every type survives slice 8; `default` of `false`, `0` and `""` included.
- Each migration from the baseline with records present ends in the same shape as an empty database.
- Dropping the display field clears `display_field_id`; a field of another table is refused.
- A failed sign-in leaves `updated_at` of the user.

## 10. Not checked

- Only the parser failure of section 3.1 was run.
- The behaviour of other database systems was not looked up.
- The files each rename touches were not counted; a slice over 400 lines is split.
