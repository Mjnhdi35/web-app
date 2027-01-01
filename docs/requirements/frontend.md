# Frontend requirements

Status: Draft. Nothing here is agreed until the owner accepts it. The design is [0008](../design/0008-frontend.md).

## From the owner (2026-12-29)

- A frontend in this monorepo: React 19 or later, Next.js 16 or later, shadcn.
- The UI library is its own package.
- Tailwind CSS for shadcn, and CSS Modules as well.
- Rendering uses SSG, SSR, ISR, client rendering and single-page navigation.
- Two apps, the admin first and the public site later.
- TanStack libraries where they help.
- More packages under `packages/`, for convenience and reuse.

Everything below is the agent's proposal.

## Admin (`apps/admin`)

| ID  | The administrator can                                                                     |
| --- | ----------------------------------------------------------------------------------------- |
| FE1 | Sign in and out with email and password; an expired session returns to sign-in            |
| FE2 | List tables and their records, with sorting, filtering, pages and a total                 |
| FE3 | Create, edit and delete records in forms made from the field types, with errors per field |
| FE4 | Change the schema: see the plan and the data it loses, then confirm                       |
| FE5 | Manage users, roles, permissions and machine tokens                                       |

Only an administrator uses the admin in its first version. An editor whose role grants some tables comes later, because the API cannot yet tell a user which tables and fields they may use.

## Public site (`apps/web`, later)

| ID  | The site                                                             | Rendering |
| --- | -------------------------------------------------------------------- | --------- |
| FW1 | Shows product pages and documentation                                | SSG       |
| FW2 | Shows demo content read from the API, refreshed by time or on demand | ISR       |
| FW3 | Shows a page that depends on the request, such as a search           | SSR       |

## Non-functional

| ID  | Requirement                                                                                  |
| --- | -------------------------------------------------------------------------------------------- |
| FN1 | A frontend calls only the public API; it imports no core, adapter, Knex or driver            |
| FN2 | A session token and a server's machine token never reach browser JavaScript                  |
| FN3 | A response that depends on the user is not cached for others                                 |
| FN4 | `web` reads with a machine token that may only read what it shows                            |
| FN5 | `packages/ui` does not depend on Next.js and calls no API; it may read the types of `sdk`    |
| FN6 | `pnpm run verify` and CI cover the frontend, including browser tests, with none skipped      |
| FN7 | Main screens work with a keyboard and meet WCAG 2.2 AA                                       |
| FN8 | A self-hosted installation starts from one Docker Compose file (needs the application image) |
| FN9 | Configuration comes from the environment and is validated at startup                         |

## Use cases

Each becomes a browser test.

| ID  | Use case                                                                                           |
| --- | -------------------------------------------------------------------------------------------------- |
| UI1 | A wrong password is refused and no cookie is set                                                   |
| UI2 | Sign in, open `product`, add a record, see it in the list                                          |
| UI3 | Save a record with a missing required field: the field shows the error                             |
| UI4 | Delete a field that holds data: the count is shown and must be confirmed                           |
| UI5 | A plan made before another change is refused and can be made again                                 |
| UI6 | A user without the administrator role cannot enter the admin                                       |
| UI7 | A session ended elsewhere: the next action asks to sign in over the page, and what was typed stays |
| UI8 | Two people change one field: the second save is refused and shows both values                      |
| UI9 | Leaving a page with unsaved text asks first                                                        |
