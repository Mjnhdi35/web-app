# 0011. Roles and permissions

- Status: Accepted (by the owner, 2026-12-26)
- Date: 2026-12-26

## Context

Phase 3 of plan 0007 (task T16 of plan 0004). ADR 0006 gives users, sessions and machine tokens; a signed-in user can only read their own record and sign out. A wrong rule here exposes data, so everything not granted is refused.

## Decision

### Model (migration 003)

| Table             | Columns besides `id`                                                              |
| ----------------- | --------------------------------------------------------------------------------- |
| `sys_roles`       | `name` (unique), `description`                                                    |
| `sys_user_roles`  | `user_id` (unique), `role_id`                                                     |
| `sys_permissions` | `role_id`, `table_id`, `action`, `filter` (may be empty), `fields` (may be empty) |

- A user has at most one role, so no two permissions ever have to be combined. The junction table allows more later.
- `action` is `read`, `create`, `update` or `delete`; one record per role, table and action.
- `filter` chooses the records; empty means all. `fields` lists the columns that may be read or written; empty means all. Both store column ids, so a rename keeps them.
- A filter compares columns of its own table. A value may be `{"$user": "id"}`, the id of the caller.
- Deleting a table deletes its permissions. Deleting a column that a filter uses is refused; a deleted column leaves `fields`.
- System tables cannot be granted. The administrator token is not a role and passes every check.

### Where it is enforced

In the core, so that every API style gets the same rules.

| Operation                          | Rule                                                                                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any                                | No permission for the table and action answers 403                                                                                                                      |
| Query                              | Only permitted fields can be returned, filtered or sorted on; `id` is always readable                                                                                   |
| Relations in `include` or a filter | Each table reached, junction tables too, needs `read`; its filter and fields apply there                                                                                |
| Create                             | Only permitted fields can be given; the new record must match the filter, or the whole write is undone. Nested records are checked by the permission of their own table |
| Update                             | Only matching records are changed; they must still match afterwards, or the write is undone                                                                             |
| Delete                             | Only matching records are deleted                                                                                                                                       |

A record outside the filter is answered like one that does not exist. The conditions of a permission do not count against the 50 of requirement N2.

### API (administrator only)

| Path                                            | What it does                       |
| ----------------------------------------------- | ---------------------------------- |
| `POST /roles`, `DELETE /roles/:id`              | Creates or deletes a role          |
| `PUT /roles/:id/permissions/:table/:action`     | Grants, with `filter` and `fields` |
| `DELETE /roles/:id/permissions/:table/:action`  | Takes it away                      |
| `PUT /users/:id/role`, `DELETE /users/:id/role` | Gives or removes the role          |

Lists are read through `/data/sys_*`.

## Not chosen

- Several roles per user: the union of row filters and field lists can show a field on records that no single role allows.
- PostgreSQL row level security: ties the rules to one database (ADR 0001).
- Anonymous access and filters on related records: not needed yet; each can be added without changing stored records.

## Consequences

- Every request of a user reads their role and the permissions of the tables it reaches.
- A delete rule `cascade` removes related records without asking for a permission on them.
- A unique error tells a caller that a value exists on a record they cannot read.

## Tests that must exist

Refused by default; own records only; a forbidden field in fields, filter, sort and include; a related table without `read`; a junction table without `read`; a nested create without permission saves nothing; an update that would move a record out of the filter; a column delete that a filter uses.
