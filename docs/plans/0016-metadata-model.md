# Plan: rework the metadata model in small parts

- Status: Approved by the owner on 2026-12-31. Every slice is written and committed locally; not pushed.
- Date: 2026-12-31
- Design: [0015](../design/0015-metadata-model.md), [ADR 0026](../adr/0026-metadata-model.md)

## Goal

The owner, 2026-12-31: change the model across the app, in small parts, while experimenting and optimising. Done when section 2 of design 0015 holds from the database to the admin.

## Scope

| In                                 | Out (not in design 0015)                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| The slices below                   | Timeouts and pool size ([research 0007](../research/0007-postgresql-foundation.md), P1 to P3) |
| Migrations, API, SDK, admin, tests | Metadata revision and cache ([ADR 0022](../adr/0022-metadata-revision.md))                    |
|                                    | The waves of [plan 0015](0015-optimise-and-restructure.md) not built yet                      |

Proposal: this plan goes before those waves, because they are written against the names it changes. Timeouts touch no name and can go at any time.

## Now

State on 2027-01-01, on branch `refactor/baseline-migration`. Every slice is written, with migrations `001` to `008`, and committed locally; nothing is pushed.

Checked: `verify` passes up to the built tests (700 passed); `e2e` passed (36). `smoke` fails only because the development database holds the older model: making it again needs the owner's approval and loses its data.

Decided while writing, for the owner to change if wrong:

- `created_at` and `updated_at` may be empty: records made before migration `007`, and those migrations make, have no known time.
- A display column that stops being text is forgotten, as a dropped one is.
- The admin has no form that sets a table's label or display column; `describe` does it through the API.

With slice 9, the last applied change is read as one record, through `latest` of the schema reader and an index on `(status, id)`.

Beside the slices: roles `dba` and `devops` with ADR 0027 (not tried on requests).

Not in this plan and not designed: a `Catalog` object over the definitions (ADR 0022 and 0024, Proposed), and developer tables declared in code then applied to the database (the owner's idea, 2027-01-01).

## Slices

One branch and pull request each, from an up-to-date `main`. The next starts after the merge.

| #   | Slice                                                                             | Migration | Done when                                                                        |
| --- | --------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------- |
| 1   | Baseline replaces `001` to `008` (written)                                        | `001`     | `verify` passes                                                                  |
| 1b  | `src/migrate/` creates the baseline with its own types and DDL                    | none      | The folder imports nothing from the core or `../schema/`; the migrate tests pass |
| 2   | Record schemas in `validation`: tables, fields, relations, links, indexes, checks | none      | The comparison test fails on a wrong type; API tests unchanged                   |
| 3   | Record schemas: users, sessions, tokens, roles, permissions, endpoints, history   | none      | Same; a developer field on `sys_users` still reads                               |
| 4   | `sys_schema_changes`, `sys_schema_change_steps`                                   | yes       | `GET /schema/changes` answers; the old names answer 404 under `/data`            |
| 5   | `sys_api_tokens`, `sys_many_to_many`, `source_` and `target_relation_id`          | yes       | A token made before the migration still signs in; a many-to-many include works   |
| 6a  | `is_disabled`                                                                     | yes       | A request with `disabled` is refused; the admin disables a user                  |
| 6b  | `is_administrator`                                                                | yes       | A session of such a role passes `/schema`; the old key is refused                |
| 7a  | `is_nullable`                                                                     | yes       | A column is added with `is_nullable`; `nullable` is refused                      |
| 7b  | `is_unique`                                                                       | yes       | Same for column and index requests                                               |
| 7c  | `is_hidden`, `is_system`                                                          | yes       | Column descriptions use them; hidden columns are still not returned              |
| 7d  | `is_public`                                                                       | no        | An endpoint is made with `is_public`; `public` is refused                        |
| 8   | `sys_fields.options`; `sys_field_options` goes                                    | yes       | Every option of every type is the same before and after                          |
| 9   | Relations of `sys_schema_changes` to users and to itself                          | yes       | Deleting a user keeps their changes                                              |
| 10  | `created_at`, `updated_at`                                                        | yes       | Changing a role moves only `updated_at`; a failed sign-in moves neither          |
| 11  | `label`, `display_field_id` through `describe`                                    | yes       | Both are set and read; a field of another table is refused                       |
| 12  | Admin shows labels and picks a relation by name                                   | none      | A browser test picks a related record without typing an id                       |

`7d` needs no migration: the column is already `is_public`.

## Every slice with a migration

- A new file in `src/migrate/` with names written out, and a line in the list of `migrate.ts`.
- A test that migrates from the baseline with records present and reads them back.
- `bootstrap.json`, the package `CLAUDE.md` and the screens that read the name, in the same change.

Size: the words of the renames match in up to 35 files (`nullable`, `administrator`), counting unrelated uses. A slice over 400 changed lines is cut again.

## Approvals and undo

| What                                                 | Needs              | Undo                                 |
| ---------------------------------------------------- | ------------------ | ------------------------------------ |
| Commit, push, pull request, merge                    | The owner asks     | Revert                               |
| Making the development database again, after slice 1 | The owner approves | Only from a `pg_dump` made before it |
| Slices 2, 3, 7d, 12                                  | -                  | Revert                               |
| Slices with a migration                              | -                  | A new migration, or restore a backup |

No slice needs a new ADR or a new package.

## Risks

| Risk                                             | Likelihood                 | Cost                            |
| ------------------------------------------------ | -------------------------- | ------------------------------- |
| A rename misses a name held as text in the admin | High before slices 2 and 3 | A screen shows an empty column  |
| Work piles up uncommitted across purposes        | Present                    | Slices cannot be reviewed apart |
