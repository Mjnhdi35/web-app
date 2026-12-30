# 0008. Frontend: apps, packages and how they reach the API

- Status: Proposed
- Date: 2026-12-29
- Changed on 2026-12-29: one app, `apps/web`, in place of `apps/admin` and `apps/web` (ADR 0019).
- Serves: [frontend requirements](../requirements/frontend.md). Decisions: [ADR 0019](../adr/0019-frontend.md), [ADR 0020](../adr/0020-administrator-role.md).

## 1. Layout

```text
apps/api        unchanged, except section 5
apps/admin      Next.js, first
apps/web        Next.js, later
packages/ui     React components: shadcn, Tailwind theme, data table
packages/fields field definition -> form schema, display text; no React
packages/sdk    typed HTTP client of the API; no React
```

| Package           | May depend on                       | Used by    |
| ----------------- | ----------------------------------- | ---------- |
| `@web-app/sdk`    | `validation`                        | admin, web |
| `@web-app/fields` | `validation`, `sdk` (types)         | admin      |
| `@web-app/ui`     | React, shadcn parts, TanStack Table | admin, web |

Lint refuses `core`, `adapter-postgres`, `knex` and `pg` in all five. `tooling/` gets a TypeScript and an ESLint preset for React; the current ones are for Node.

A package is added when it has a caller. Not made now: `hooks`, `utils` and `config` packages (no second caller), `auth` (only the admin signs people in), an icons package (`lucide-react` is used directly).

## 2. Libraries

Versions read from npm on 2026-12-29. Licences are what npm reports; transitive ones are checked after install.

| Library                   | Version | Licence          | Use                                   |
| ------------------------- | ------- | ---------------- | ------------------------------------- |
| `next`                    | 16.5.3  | MIT              | Both apps                             |
| `react`                   | 19.3.1  | MIT              | Both apps, `ui`                       |
| `tailwindcss`             | 4.3.5   | MIT              | Styling                               |
| `shadcn` (command)        | 4.24.1  | MIT, not checked | Copies components into `ui`           |
| `@tanstack/react-query`   | 5.109.0 | MIT              | Server state in the admin             |
| `@tanstack/react-table`   | 9.3.8   | MIT              | Data table with server sort and pages |
| `@tanstack/react-form`    | 1.33.6  | MIT              | Record and schema forms               |
| `@tanstack/react-virtual` | 3.15.5  | MIT              | Only if a list is measured to be slow |
| `@playwright/test`        | 1.66.1  | Apache-2.0       | Browser tests                         |

TanStack Router and Start are not used: Next.js owns routing.

Licences outside `scripts/check-licenses.ts`:

- `caniuse-lite` (CC-BY-4.0), needed by Next.js: needs the owner's decision.
- `sharp` brings `libvips` (LGPL-3.0-or-later): leave it out with pnpm `ignoredOptionalDependencies`, and set `images.unoptimized`. Not tried.
- `lightningcss` (MPL-2.0) is excepted as a test tool; it would now build the apps' CSS, so the reason has to be decided again.

### Styling

- Tailwind utilities for the shadcn components and for ordinary layout.
- CSS Modules (`*.module.css`, built into Next.js, no package) for styles that utilities express badly, such as a complex grid or an animation.
- Both take colours and spacing from the CSS variables of the theme in `ui`, so no value is written twice.

### As installed

The layout follows the Next.js and shadcn documentation (owner, 2026-12-29): `app/` at the root of the app, the alias `@/*`, Cache Components on, shadcn style `base-nova`, and the default theme. shadcn's `cn` package (MIT) stands for `clsx` and `tailwind-merge`. Left out until used: `shadcn/tailwind.css`, `next-themes`, the Geist fonts and `eslint-config-next`. TanStack libraries are installed with their first screen.

## 3. `packages/sdk`

```ts
createClient({ baseUrl, token?, fetch? })
```

| Group     | Methods                                                                  | API                 |
| --------- | ------------------------------------------------------------------------ | ------------------- |
| `auth`    | `signIn`, `signOut`, `me`                                                | `/auth/*`           |
| `records` | `list`, `query`, `get`, `create`, `update`, `remove`                     | `/data/:table`      |
| `schema`  | `tables`, `table`, `plan`, `apply`, `changes`, `change`                  | `/schema/*`         |
| `users`   | `create`, `update`, `setRole`, `removeRole`, `issueToken`, `revokeToken` | `/users`, `/tokens` |
| `roles`   | `create`, `remove`, `grant`, `revoke`                                    | `/roles`            |

- Responses are checked with schemas from `@web-app/validation`; the types come from those schemas, so the browser build pulls in no core code.
- A refusal throws `ApiError { status, message, fields }`, the shape of `errors.ts`. No answer at all is `status: 0`.
- The client retries nothing; TanStack Query decides for reads, and writes are not retried.
- `token` is a string or a function that returns one.

## 4. `apps/admin`

### Routes

| Path                       | Screen                         |
| -------------------------- | ------------------------------ |
| `/sign-in`                 | Email and password             |
| `/content/[table]`         | Records                        |
| `/content/[table]/new`     | New record                     |
| `/content/[table]/[id]`    | One record                     |
| `/model`, `/model/[table]` | Tables, fields, plan and apply |
| `/users`, `/roles`         | Users, tokens, permissions     |

### Rendering

The server renders the frame and checks the session (SSR). Lists, forms and the schema editor run in the browser with TanStack Query; a list may be prefetched on the server. Page, page size and sort are in the URL. Filter values are not, because a URL lands in logs.

### Session

```text
browser -> admin (cookie) -> admin server adds Bearer -> API
```

| Admin route          | Does                                                                      |
| -------------------- | ------------------------------------------------------------------------- |
| `POST /session`      | Signs in at the API, sets the cookie, returns no token                    |
| `DELETE /session`    | Signs out at the API and clears the cookie                                |
| `ANY /api/[...path]` | Forwards to `/data`, `/schema`, `/users`, `/roles`, `/tokens`, `/auth/me` |

- Cookie `__Host-session`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, expiring with the session. It needs HTTPS, except on localhost.
- A request other than GET must have an `Origin` equal to `ADMIN_URL`; otherwise 403.
- The forwarder refuses every other path, `/auth/sign-in` above all, which would hand the token to the browser.
- A 401 from the API clears the cookie and leads to `/sign-in`.
- A new machine token does reach the browser: it is shown once, as the API does.
- The body limit is 1 MiB, as at the API.

Variables, validated at startup: `API_URL` (server only) and `ADMIN_URL`. Both go into `.env.example`.

The API sees the admin server's address for every sign-in, so a per-address limit belongs in the proxy in front of the admin.

### Forms from definitions

`packages/fields` turns a table definition into a validation schema and an input kind.

| Field type                              | Input                                                                |
| --------------------------------------- | -------------------------------------------------------------------- |
| `string`, `uuid`                        | Text                                                                 |
| `text`                                  | Text area                                                            |
| `integer`, `bigint`, `float`, `decimal` | Number, with `min` and `max`; `bigint` and `decimal` keep their text |
| `boolean`                               | Switch; three states if nullable                                     |
| `date`, `datetime`                      | Date, date and time                                                  |
| `json`                                  | Text area that must parse                                            |
| Reference                               | Id of the record                                                     |

The API stays the authority: the browser check only gives an early message. A reference shows the id, because no field says which value names a record.

### Schema changes

Edit, then `plan`, then show each step with its cost and lost data, then confirm, then `apply` with `confirmDataLoss`. A 409 discards the plan and offers a new one.

## 5. API change

The admin needs a person who is an administrator ([ADR 0020](../adr/0020-administrator-role.md)).

| Layer    | Change                                                                                    |
| -------- | ----------------------------------------------------------------------------------------- |
| Model    | `sys_roles.administrator`, boolean, not null, default false; a new migration              |
| Contract | `Principal.administrator`, set by `authenticate` for a session, never for a machine token |
|          | `requireAdministrator` and `AccessCheck.for` accept such a principal                      |
| API      | `POST /roles` takes `administrator`; `GET /auth/me` returns `administrator`               |
|          | `onlyAdministrator` lets such a principal through                                         |

Errors stay as they are: 403 for anyone else. The migration number is the next free one when it lands; ADR 0014 also proposes a migration.

## 6. Alternatives rejected

| Alternative                        | Why not                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------- |
| Static export for the admin        | No cookies or server; tables made at run time have no build-time routes |
| Token in `localStorage`, with CORS | One script injection reads it                                           |
| Cookie set by the API              | Changes the API's authentication and adds CSRF handling there           |
| `ADMIN_TOKEN` typed into the admin | A token that never expires and names nobody, in daily use               |
| One Next.js app for both           | Public caching next to private data                                     |
| Turborepo                          | ADR 0001; `pnpm -r` is enough until builds are measured to be slow      |

## 7. Test ideas

| Where           | Tests                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| `sdk`           | Each refusal shape; an unexpected answer; no connection                                                              |
| `fields`        | Each type; nullable; bounds; large `bigint` and `decimal` keep every digit                                           |
| API             | Administrator session passes; machine token of the same user gets 403; role removed takes effect on the next request |
| Admin forwarder | No cookie 401; foreign `Origin` 403; `/auth/sign-in` refused; no token in any body                                   |
| Browser         | UI1 to UI7                                                                                                           |

## 8. Not verified

- Nothing was installed or built.
- shadcn's monorepo command creates a Turborepo; setting up `components.json` by hand with `pnpm -r` has not been tried.
- Whether Turbopack resolves the `source` export condition of workspace packages in `next dev`.
- That Next.js runs with `sharp` left out.
