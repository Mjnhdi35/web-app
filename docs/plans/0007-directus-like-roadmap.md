# Plan: a Directus-like headless backend, in phases

Status: Written by the agent on 2026-12-26 at the owner's request ("tự lên kế hoạch như staff ... rồi thực hiện viết mã": plan it yourself as staff, then write the code). Phase 1 is being built; each later phase starts on the owner's request.

It takes up tasks T15 to T19 of [plan 0004](0004-backend-execution.md) again and keeps the principles of [plan 0003](0003-v1-roadmap.md). Features come from our own requirements and public documentation only.

## Rules for every phase

- One short branch and pull request per slice.
- A phase is done when its requirements are tests that pass against PostgreSQL, `pnpm run verify` exits 0, and the built API answers one accepted and one refused call.
- A phase that adds or changes a system table needs an accepted ADR and a new migration first.

## Phases

| #   | Phase                               | Functional requirements                                      | Done when                                                                 |
| --- | ----------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 1   | Table and column definitions        | Below                                                        | P1.1 to P1.6 pass                                                         |
| 2   | Users and authentication (ADR 0006) | Sign in and out, sessions, machine tokens, lockout           | A revoked or expired token is refused; secrets are never returned         |
| 3   | Roles and permissions               | Policies per table and action, row filter, field list        | Denied by default, including through relations, filters and nested writes |
| 4   | Installable release                 | License, Docker image, request limits, CORS, drift check     | A new user installs from the README alone                                 |
| 5   | Schema snapshots                    | Export, plan, apply                                          | A stale snapshot is refused; needs IDs that are stable across databases   |
| 6   | Hooks, events and webhooks          | Extension files, events after commit                         | No event is sent for a rolled-back write                                  |
| 7   | Files                               | Upload, metadata, storage adapter, access by permission      | A file without permission is not served                                   |
| 8   | Activity and revisions              | Who changed which record, and the earlier values             | A change can be read and restored                                         |
| 9   | Admin frontend                      | Data model, content, users and roles, through the public API | Its own plan                                                              |
| 10  | Cloud service                       | One instance and database per customer                       | Its own plan                                                              |

Custom endpoints stored in the database (owner's decision in plan 0004) belong to phase 6 and need their ADR first.

## Phase 1: table and column definitions

It closes G1 to G5 of [design 0001](../design/0001-table-and-column-definitions.md). No system table changes: the description columns exist.

| ID   | Requirement                                                                            |
| ---- | -------------------------------------------------------------------------------------- |
| P1.1 | A table description is returned, and can be changed or removed (`describe`)            |
| P1.2 | A column description can be set, read and changed, and survives rename and type change |
| P1.3 | A column can be declared `unique` when the table is created or the column is added     |
| P1.4 | The plan refuses a unique column whose default would repeat in existing records        |
| P1.5 | `add_reference` creates the column `<name>_id` and its relation in one change          |
| P1.6 | `GET /schema/tables/:name` returns `unique` and `description` for each column          |

Differs from the design draft: the input keeps `nullable`, because renaming it to `required` breaks existing callers for no new ability.

Not in phase 1: UUID keys (G6), readable constraint names (G7), `created_at` and `updated_at`.
