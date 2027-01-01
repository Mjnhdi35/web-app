# 0028. Snapshots of schema, roles and endpoints

- Status: Proposed
- Date: 2027-01-01
- Extends [ADR 0003](0003-content-schema-source-of-truth.md). Sources: [research 0009](../research/0009-comparable-systems.md), sections 1, 2 and 4.

## Context

ADR 0003 chose the database as the authority, with snapshot files applied by command; none is built. Research 0009 shows the risks to avoid: a sync that drops without confirmation (Strapi), a `force` that skips the check of the target (Directus), dropping inconsistent metadata together with permissions (Hasura), generated history that forks between branches (Payload), and defaults or types changed in transit (Directus).

Decided by the owner on 2027-01-01: a snapshot holds the schema, the roles and the endpoints, in parts that can be applied apart; the schema is built first; it never holds users, tokens, secrets or records.

## What a snapshot holds

Three JSON files in one directory, each with its own header. Any one can be applied.

| File             | Holds                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.json`    | Developer tables, fields with their options, labels and display column, relations, many-to-many links, indexes, checks, and the fields a developer added to system tables |
| `roles.json`     | Roles, `is_administrator`, permissions with filter and field list                                                                                                         |
| `endpoints.json` | Endpoints, methods, `is_public`, roles, field list and filter                                                                                                             |

Never: users, sessions, tokens, which user has which role, schema history, local ids, times, records. A constant written into a default, a list of choices or a filter is part of the definition and is exported. A filter naming a user id means a different user elsewhere; export warns about it.

## 1. Identity between instances

Local integer ids differ between databases and are not exported. Two options:

|                                                      | A. A stable key (UUID) on each definition    | B. Match by name; renames written in the file                    |
| ---------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| Rename                                               | Same key, new name: a rename step, data kept | Kept only if someone writes `{from, to}`; otherwise drop and add |
| Indexes, checks, multi-column unique (no name today) | Keys                                         | Matched by their whole content                                   |
| Delete, then add the same name                       | Two keys: correctly shown as loss            | Looks unchanged                                                  |
| Migration                                            | Yes                                          | None                                                             |
| Hand-written files                                   | Must invent keys                             | Easy                                                             |
| Databases built separately                           | Need a first adoption                        | Just work                                                        |

**Proposal: A.** ADR 0003 decision 2 already asks for a stable ID. Certainty: high.

Rules under A:

- `key` on tables, fields, relations, links, indexes, checks, roles and endpoints. A permission is (role key, table key, action); a method is (endpoint key, method).
- The core makes the key when the definition is made. A migration adds and fills the column for existing ones. A key never changes and is never reused.
- A name is still unique where it is today. Two renames that swap names go through a temporary name inside the transaction.
- **Adoption.** A key the target does not have, beside a name it does have, is refused. With `--adopt` the plan lists each match and gives the target the file's key; it applies nothing else in that run.

## 2. Format version

```json
{ "format": 1, "part": "schema", "writtenBy": "009-definition-keys", "tables": [] }
```

- `format` is a whole number. Any change to the shape of a file raises it, including a new optional property or field type.
- A newer format than the program knows is refused. An older one is converted in memory by a function per step; the file is not rewritten. No option overrides either rule.
- `writtenBy` is the last system migration of the writer, for messages only: packages have no version yet.
- Unknown properties are refused. A target whose adapter lacks a capability refuses in the plan.
- The form is canonical: fixed order of properties, lists sorted by key, LF, no times. Equal definitions give equal bytes.

## 3. Plan, confirm, apply

The flow of `ChangeService` is reused; a snapshot is one more way to produce changes.

1. `snapshot plan <dir> [--parts schema,roles,endpoints] [--remove]` reads the target, compares by key and turns the difference into changes. Schema changes go through the existing planner, so counts and refusals are the same as for a change made by hand.
2. The plan holds: the steps with their losses; what is removed; what gives more access; what the target alone has; `baseVersion`; and a digest of the file and of the target's parts.
3. `snapshot apply` takes the directory and the plan. Under the schema lock it compares the digests, builds the plan again (the given one is not trusted), checks the confirmations and runs every step in one transaction. It is recorded in `sys_schema_changes`.

The digests are needed because `baseVersion` is the id of the last schema change: a grant or an endpoint does not move it. Role and endpoint writes must therefore take the same lock as schema changes, which they do not today.

Order inside one apply: removals of permissions and endpoint parts, then the schema, then the rest. With `schema` alone, a change that a permission or endpoint filter blocks is refused, as today.

**Stale files.** ADR 0003 asks to refuse a snapshot whose base is older than the target. Local versions of two databases cannot be compared. Proposed instead: the target keeps the digest of its state after the last apply. If its current state differs, someone changed it since, and apply needs `--confirm-target-changed`. This replaces that consequence of ADR 0003.

No `force` skips a digest: plan again.

## 4. What only the target has; confirmations

Default: **add and change only**. What the target alone has is listed and kept. With `--remove` it is removed.

| Confirmation               | Needed when                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `--confirm-data-loss`      | Records or values are lost (as today)                                                               |
| `--confirm-removal`        | Any definition is removed: table, field, relation, index, check, role, permission, endpoint, method |
| `--confirm-access`         | Anyone can reach more                                                                               |
| `--confirm-target-changed` | See "Stale files"                                                                                   |

Each is given for one plan: it is refused when the rebuilt plan lists anything more, including a higher count of records.

"More access" is: a new permission; a field added to a list, or a list replaced by all fields; **any change of a filter** (two filters cannot be compared safely); a role becoming administrator; a new method, a method becoming public, a role or field added to it; and a new field in a table where a permission covers all fields. Less access needs no confirmation but is listed.

Removing a role unassigns its users; the plan counts them. Removing a table or field lists the permissions and endpoint parts that go with it.

## 5. Tests that prove it

| Test                                                                                                                                                                                       | Expected                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Round trip: a database with every field type, option, default, constraint, index, relation kind, on-delete rule, role rule and endpoint method; export, apply to an empty database, export | The two directories are byte-identical                                                |
| Apply twice                                                                                                                                                                                | The second plan has no step and adds no history row                                   |
| Failure in the middle: a step refused by the data, and a fault injected after the first step                                                                                               | Definitions, data and digests are unchanged. The only write is one failed history row |
| Rename a table and a field in the file                                                                                                                                                     | Rename steps; every value is still there                                              |
| Swap two names                                                                                                                                                                             | Applies; values follow their keys                                                     |
| A file without a table, no `--remove`                                                                                                                                                      | The table stays and is listed                                                         |
| Each confirmation left out in turn                                                                                                                                                         | Refused, nothing changed                                                              |
| A record added, or a grant changed, between plan and apply                                                                                                                                 | Refused                                                                               |
| Newer `format`, unknown property                                                                                                                                                           | Refused                                                                               |
| Only `schema`, then only `roles`, then only `endpoints`                                                                                                                                    | Same result as all three at once                                                      |
| Files searched for a known user email, token digest and record value                                                                                                                       | Not found                                                                             |

## Errors and limits

Errors are the core's: `invalid` (format, unknown property, missing confirmation), `conflict` (digest or version moved, key or name clash), `not_found` (an endpoint or role naming something absent from file and target). Messages hold names and counts, never values. The command reads files, so the 1 MiB body limit does not apply; an HTTP route is not part of this decision.

## Migration and build order

1. Migration: a `key` column, filled and unique, on the system tables named in section 1.
2. Schema part: export, then plan and apply.
3. Lock for role and endpoint writes; roles part; endpoints part.

Undo: the migration only adds columns; code is reverted; an applied snapshot is undone by applying the earlier one, which does not bring back lost data.

## Not chosen

- One file for everything: parts could not be reviewed or applied apart.
- Replaying the change history: it differs between instances and forks between branches.
- Applying at startup (ADR 0003, decision 1).
- Merging two snapshots that changed independently (ADR 0003).

## Consequences

- The core gains comparison and canonical writing; most steps use existing change kinds. Renaming a relation, role or endpoint and changing a delete rule have no change kind today.
- Keys become part of every definition, also for installations that never use snapshots.
- `packages/core` stays free of SQL; the command lives in `apps/api`.
