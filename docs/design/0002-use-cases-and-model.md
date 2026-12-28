# Use cases, flows and the 3NF system model

- Status: Approved by the owner on 2026-12-27. The ADR that supersedes [ADR 0008](../adr/0008-system-model.md) is step S4a of [plan 0011](../plans/0011-restructure.md).
- Date: 2026-12-27

The owner asked for: a 3NF database model designed with a staff review, the flow of the application first, and the use cases of the project.

## 1. What the product does

A developer describes tables in a neutral form. The system stores the description in physical tables, creates real database tables from it, and serves them over an API with users and permissions. There is no interface yet: every step is an API call or a command.

## 2. Actors

| Actor         | Who                                             |
| ------------- | ----------------------------------------------- |
| Operator      | Has the server: installs, migrates, backs up    |
| Administrator | Defines tables, users, roles                    |
| User          | A person using the developer's application      |
| Program       | A server or job that calls the API with a token |

## 3. Use cases

| ID   | Actor         | Use case                     | Main flow                                                   | Refused when                                             |
| ---- | ------------- | ---------------------------- | ----------------------------------------------------------- | -------------------------------------------------------- |
| UC1  | Operator      | Install                      | Set the environment, start the database, migrate, start     | A required value is missing; system tables are older     |
| UC2  | User          | Sign in and out              | Email and password give a session; sign-out ends it         | Wrong password, disabled, locked                         |
| UC3  | Administrator | Create a table               | Send the definition, read the plan, apply                   | Invalid or taken name; `sys_` prefix                     |
| UC4  | Administrator | Change a table               | Add, rename, retype or delete a field, then plan and apply  | Data would be lost and not confirmed; stale plan         |
| UC5  | Administrator | Relate tables                | Declare a reference field, or link two through a junction   | Target missing; existing values match no record          |
| UC6  | Administrator | Index and make unique        | Mark one field, or name several                             | Existing values repeat                                   |
| UC7  | Administrator | Read definitions and history | List tables, read one, read the changes and their steps     | -                                                        |
| UC8  | Administrator | Manage users and tokens      | Create, disable, set password, issue and revoke tokens      | Taken email; short password                              |
| UC9  | Administrator | Manage roles                 | Create a role, grant per table and action, assign to a user | Unknown table or field; a system table                   |
| UC10 | User, Program | Read records                 | Filter, sort, page, include related records                 | No permission; a field outside the grant                 |
| UC11 | User, Program | Write records                | Create, update, delete, one or many, with nested records    | No permission; invalid value; a record still referred to |

## 4. Flows

### First run

```mermaid
flowchart TD
  A[Operator: set environment] --> B[Start database]
  B --> C[Run migrate]
  C --> D[Start API]
  D --> E[Administrator: create tables, then relations]
  E --> F[Create a role and grant it]
  F --> G[Create a user or token, give the role]
  G --> H[User or program reads and writes]
```

### A user in the application

1. Signs in and gets a session token.
2. Reads their own record.
3. Lists and queries the tables their role grants; sees only the granted records and fields.
4. Creates, changes and deletes within the grant.
5. Signs out, or the session expires.

### One data request

1. Authenticate the token: administrator, session or machine token.
2. Load the table definition: from the cache if its version is current.
3. Check the permission; add the role's filter and field list.
4. Check the request against the definition and build a neutral query or write.
5. The adapter turns it into database operations.
6. Shape the result. Errors name fields, never record values.

### One definition change

1. Check the request.
2. Plan: compare with the definitions and data; give steps, cost and what is lost.
3. The administrator applies, confirming a loss.
4. Take the lock; rebuild the plan; refuse if it is stale.
5. Change the real tables and the definition records, record the change, raise the table versions, in one transaction where the adapter has it.

## 5. Model (3NF)

Rules: each fact is stored once; no column depends on another non-key column; lists are rows, not arrays. Every table has an auto-number `id`, which is its only primary key. A user table's `id` needs no extra record to say so.

### Definitions

| Table               | Columns besides `id`                                                                                                | Unique                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `sys_tables`        | `name`, `description`, `version`, `is_system`                                                                       | `name`                                             |
| `sys_fields`        | `table_id`, `name`, `position`, `type`, `nullable`, `is_unique`, `is_indexed`, `is_system`, `hidden`, `description` | (`table_id`, `name`)                               |
| `sys_field_options` | `field_id`, `key`, `value`                                                                                          | (`field_id`, `key`)                                |
| `sys_relations`     | `field_id`, `target_table_id`, `name`, `reverse_name`, `on_delete`                                                  | `field_id`; (`target_table_id`, `reverse_name`)    |
| `sys_links`         | `near_relation_id`, `far_relation_id`, `name`                                                                       | (`near_relation_id`, `far_relation_id`)            |
| `sys_indexes`       | `table_id`, `is_unique`                                                                                             | -                                                  |
| `sys_index_fields`  | `index_id`, `field_id`, `position`, `descending`                                                                    | (`index_id`, `position`), (`index_id`, `field_id`) |

- A table is stored as a row, a fact every field has as a column, and an optional setting of some types as a key and value: `length`, `precision`, `scale`, `default`.
- Every table is described here, system tables included. `is_system` marks what only a migration may change. A developer may add fields to `sys_users`; those are not system fields.
- A `hidden` field, such as `password_hash`, is never returned, filtered or sorted on.
- A relation is a foreign key from one field to the `id` of a table, so no referenced column is stored. Its source table is the table of the field.
- `sys_links` is many-to-many: two relations of one junction table. One row per direction that has a name.
- `is_unique` and `is_indexed` are for one field. `sys_indexes` holds two fields or more, so one fact has one place.
- Constraint and index names in the database are made from these ids and are not stored.

### History

| Table              | Columns besides `id`                                                                    |
| ------------------ | --------------------------------------------------------------------------------------- |
| `sys_changes`      | `actor_id`, `base_change_id`, `request`, `status`, `error`, `created_at`, `finished_at` |
| `sys_change_steps` | `change_id`, `position`, `operation`, `cost`, `loses_data`, `status`, `error`           |

The schema version is the last applied change, and whether a change is destructive follows from its steps, so neither is stored.

### Identity and access

| Table                   | Columns besides `id`                                                               | Unique                            |
| ----------------------- | ---------------------------------------------------------------------------------- | --------------------------------- |
| `sys_users`             | `email`, `password_hash`, `disabled`, `role_id`, `failed_sign_ins`, `locked_until` | `email`                           |
| `sys_sessions`          | `user_id`, `token_digest`, `expires_at`                                            | `token_digest`                    |
| `sys_tokens`            | `user_id`, `name`, `token_digest`, `expires_at`                                    | `token_digest`                    |
| `sys_roles`             | `name`, `description`                                                              | `name`                            |
| `sys_permissions`       | `role_id`, `table_id`, `action`, `filter`, `all_fields`                            | (`role_id`, `table_id`, `action`) |
| `sys_permission_fields` | `permission_id`, `field_id`                                                        | (`permission_id`, `field_id`)     |

`all_fields` is needed: without it, deleting the last listed field would leave no rows and widen the grant to every field.

### Where 3NF is not applied

`sys_field_options.value`, `filter`, `request` and `operation` hold one JSON value each. The system reads and writes each as a whole. Ids inside `filter` are not checked by the database, so the core must check them.

## 6. Staff review

| Finding                                                                                                      | Consequence                                     |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| 3NF removes duplication, not tables: 15 instead of 16. Loading a table still reads up to 5 or 6 of them      | Do not expect fewer joins only from normalizing |
| Check constraints are dropped from this draft. The code has them today; requirement F2 does not ask for them | Owner decides                                   |
| Composite foreign keys and keys other than integer `id` are not possible                                     | UUID keys, if wanted, must be decided now       |
| Uniqueness of a relation name against field names spans tables                                               | The core checks it, not the database            |
| `role_id` on the user replaces the junction table of [ADR 0011](../adr/0011-roles-and-permissions.md)        | Several roles per user later needs a migration  |
| Nothing is released, so the migrations can be rewritten instead of converted                                 | Deletes development data; needs approval        |

## 7. Open questions

1. Is the administrator an account that signs in, or only the token from the environment as today?
2. Does a visitor without an account read public records?
3. Keep check constraints?
4. Integer keys only?
