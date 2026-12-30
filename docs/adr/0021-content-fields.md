# 0021. Content fields

- Status: Accepted by the owner on 2026-12-29, who asked for milestone M3 and approved that the agent writes this record.
- Date: 2026-12-29

## Context

Milestone M3 of [plan 0014](../plans/0014-headless-cms.md): a blog post needs to know who wrote it and when, a status from a fixed list, an address-like text, a time of day, and names a person can read in a form.

## Decision

- `time` is a new column type: a time of day without a time zone.
- A field may have more settings, stored as field options like `min` and `max`:

| Option    | Value                                                  | Fields                                |
| --------- | ------------------------------------------------------ | ------------------------------------- |
| `format`  | `email` or `slug`                                      | `string`                              |
| `choices` | 1 to 100 different texts that fit the length           | `string`, not with `format`           |
| `label`   | 1 to 100 characters                                    | any                                   |
| `widget`  | `text` or `textarea`                                   | `string`, `text`, without choices     |
| `auto`    | `created_at`, `updated_at`, `created_by`, `updated_by` | `datetime` (`_at`), `integer` (`_by`) |

- The core checks `format` and `choices`, as it checks bounds. The database gets no constraint for them.
- An `auto` field is set by the core on every write, after the hooks. A caller may not send it, and no permission is needed for the server to set it.
- An `auto` field may be empty and has no default. It is chosen when the field is made and is not changed later.
- `created_by` and `updated_by` hold the id of the user, without a relation: relations do not reach system tables. The environment token is no user, so it leaves them empty.
- Developer tables alone take `auto`: users are not written through the record writer.
- `choices` can change when every stored value is among them. `format` can be added or changed only while the field holds no value, because the database cannot check it the way the core does.
- Migration `007-content-fields` widens the two checks of the system tables.

## Not chosen

- `enum`, `email` and `slug` as types: each would be one more case in every switch over types, for what is text in the database.
- A database enum type: only some databases have one (ADR 0005).
- Triggers for `auto` fields: the rule would live in one adapter only.

## Consequences

- A value written outside the API is not checked for `format` or `choices`.
- A field cannot be given a `format` once it holds values.
- Existing tables get none of this by themselves; fields are added by a schema change.
