# apps/api

## Commands

`pnpm --filter @web-app/api dev` (Node runs the TypeScript directly, restarts on change), `build`, then `start` runs `dist/`.

`lint` checks this app alone.

TypeScript and ESLint rules come from `tooling/`; change them there, not here.

## Layout

- `src/main.ts`: process entry. Reads the config, listens, and shuts down on SIGTERM or SIGINT.
- `src/app.ts`: `createApp()` builds the Express app without listening, so tests use any free port. Routes it is given sit behind the token.
- `src/routes.ts`: `/schema` (`schema-routes.ts`: plan, apply, tables, change history) and `/data` (`data-routes.ts`: list, query with `POST /:table/query`, read by id, create, update, delete; `PATCH` and `DELETE` also take `/:table/:id`). Every table has these at once, with no restart. System tables are read through the same endpoints and cannot be written. `src/services.ts` builds what they call; a schema change clears this instance's definition cache.
- `src/body.ts`: checks a request body against the shape a route expects.
- `src/auth.ts`: accepts the administrator token, a session token or a machine token; only `/health` and `POST /auth/sign-in` are open.
- `src/auth-routes.ts`: sign-in, sign-out, own record, users and tokens (ADR 0006). A route added after `onlyAdministrator` in `app.ts` is closed to users, except under `/data/`, where each handler passes `accessFor(response)` to the core.
- `src/role-routes.ts`: roles, their permissions and the role of a user, for the administrator (ADR 0011).
- `src/request-log.ts`: method, path, status and time, never the query, headers or body.
- `src/errors.ts`: the JSON 404 and error handlers. Every error answers `{"error":{"message":...}}`. What the core refuses answers 400, 404, 409 or 503 with its own message (names, never record values) and `fields` for invalid records; anything else gives the status text only.
- `src/shutdown.ts`: closes the server, then cuts connections that outlive the time limit.
- `src/config.ts`: the only place that reads environment variables.
- `src/migrate-command.ts`: `db:migrate`. Database work goes through the adapter from `@web-app/adapter-postgres`; the API holds no Knex or SQL.
- `dev` and `db:migrate` run the source of workspace packages (`--conditions=source`); `start` runs their `dist/`.
- Tests sit next to the code as `*.test.ts`; the build excludes them.

## Invariants

- A new environment variable is added to the root `.env.example`, with a safe development default, in the same change. `dev` loads that file, then `.env`; `start` loads neither.
- Relative imports end in `.ts`; the compiler rewrites them to `.js`.
- Only erasable TypeScript syntax (no `enum`, no parameter properties), because Node strips types without compiling.
