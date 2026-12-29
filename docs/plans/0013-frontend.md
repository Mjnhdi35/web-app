# Plan: the frontend

- Status: The owner chose option B (admin first, public site later) on 2026-12-29 and asked for the plan and for the senior role to carry it out. F0 to F2 need no other decision; each later slice waits for what its row names.
- Design: [0008](../design/0008-frontend.md), [ADR 0019](../adr/0019-frontend.md), [ADR 0020](../adr/0020-administrator-role.md)
- Requirements: [frontend](../requirements/frontend.md)

## Goal and scope

An admin application and the packages it shares with a later public site, in this repository, set up so that an agent can work in each part from its instructions.

Out of scope: an editor who is not an administrator, files, localisation, the application image (plan 0010, S1).

## Slices

One branch and pull request each. Every slice adds the `CLAUDE.md` of what it creates and a line in `llms.txt`. Undo: revert the squash commit.

| #   | Slice                                                          | Needs first                   | Done when                                                                               |
| --- | -------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| F0  | Documentation for agents: `AGENTS.md`, `llms.txt`              | -                             | Every link in both files exists                                                         |
| F1  | `packages/sdk`                                                 | -                             | Tests pass for each group of methods, a refusal, an unexpected answer and no connection |
| F2  | `packages/fields`                                              | -                             | Each field type accepts and refuses; `bigint` and `decimal` keep every digit            |
| F3  | Administrator role in the API                                  | ADR 0020 accepted             | Such a session passes `/schema`; a machine token of the same user gets 403              |
| F4  | React presets in `tooling/`, `packages/ui`, `apps/admin` shell | Licences of design section 2  | `build` builds the admin; lint refuses `core` and `knex` in it                          |
| F5  | Sign-in, cookie, forwarder                                     | ADR 0019 accepted, F1, F3, F4 | UI1, UI6, UI7; no response body holds the session token                                 |
| F6  | Records: list, filter, create, edit, delete                    | F2, F5                        | UI2, UI3                                                                                |
| F7  | Schema editor with plan and confirm                            | F5                            | UI4, UI5                                                                                |
| F8  | Users, roles, permissions, tokens                              | F5                            | A role made in the admin limits a user's API call                                       |
| F9  | `apps/web`                                                     | Its own design                | FW1 to FW3                                                                              |

## State

| Slice        | State                                                              |
| ------------ | ------------------------------------------------------------------ |
| F0 to F2     | Written, same 5 fail                                               |
| F4           | Written. verify: all pass but 5 package-exports tests (2026-12-29) |
| F3, F5 to F9 | Waiting, see "Needs first"                                         |

## For the owner to decide

1. Accept ADR 0020 (administrator role).
2. Done on 2026-12-29: `caniuse-lite` allowed, `sharp` left out, `lightningcss` also builds the apps.
3. Accept the session design of ADR 0019.
