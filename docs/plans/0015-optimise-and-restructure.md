# 0015: Optimise and restructure the repository

Approved by the owner on 2026-12-30. It orders the work of designs 0009 to 0013.

## When a part is its own package

It has at least two real users, or it is a boundary lint must hold, or it is published alone. Otherwise a folder.

| Part                      | Decision                                                                |
| ------------------------- | ----------------------------------------------------------------------- |
| `validation`              | Gains field types, value rules and the filter shape                     |
| `core`                    | One package, folders by feature                                         |
| `adapter-postgres`, `sdk` | Stay                                                                    |
| `ui`                      | Stays, and only displays                                                |
| `fields`                  | Merged into `apps/web`                                                  |
| `apps/api`                | Modules in the manner of NestJS ([0013](../design/0013-api-modules.md)) |
| `apps/web`                | Components grouped by feature, `lib/` split by server and client        |

## Waves

| Wave | Content                                                                                                            | State                   |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| 0    | Batch inserts, checks built once, many-to-many assembly ([0011](../design/0011-flows-and-structures.md), F1 to F3) | done                    |
| 1    | Shared rules into `validation`; `fields` merged into `apps/web`                                                    | rules done; merge waits |
| 2    | Connection, system tables as code, metadata snapshot ([0012](../design/0012-startup-to-request.md), S1 to S3)      |                         |
| 3    | API modules and injection (0013, A1 and A2, with 0012 S4)                                                          |                         |
| 4    | Folders of `core` and `web` ([0009](../design/0009-core-restructure.md))                                           |                         |
| 5    | Redis ([0010](../design/0010-redis-cache-pubsub.md))                                                               |                         |

ADR 0022 to 0025 are Proposed; each is accepted before the wave that needs it.
