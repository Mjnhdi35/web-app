# apps/api

## Commands

`pnpm --filter @web-app/api dev` (Node runs the TypeScript directly, restarts on change), `build`, then `start` runs `dist/`.

`lint` checks this app alone.

TypeScript and ESLint rules come from `tooling/typescript` and the root `eslint.config.js`; change them there, not here.

## Layout

- `src/main.ts`: process entry. Reads the config, starts the kernel, listens, and shuts down on SIGTERM or SIGINT. With `AUTO_MIGRATE=true` it first creates or upgrades the system tables. It exits with code 1, without listening, when the database is away, is from an older unreleased model, or lacks a migration and the flag is off.
- `src/services.ts`: builds the services with `awilix` and adds the kernel modules; `start` runs them, `close` stops them and closes the adapter.
- `src/http/app.ts`: `createApp()` builds the Express app without listening, so tests use any free port. Routes it is given sit behind the token; only the public content routes (`endpoints` option) and CORS (`corsOrigins`) come before it.
- `src/routes/`: `api.ts` mounts `/schema` (plan, apply, tables, change history), `/data` (list, query with `POST /:table/query`, read by id, create, update, delete), users, roles and `/endpoints` (`endpoints.ts`, administrator only). Every table has `/data` at once, with no restart. System tables are read through the same endpoints and cannot be written. A route added after `onlyAdministrator` is closed to users, except under `/data/`, where each handler passes the caller to the core.
- `src/routes/public.ts`: `/api/:name[/:id]` and `/openapi.json` (`openapi.ts`), for callers with or without a token. The core decides what a caller may do; the body is read only after that.
- `src/routes/auth.ts`: sign-in, sign-out, own record (ADR 0006); `users.ts` and `roles.ts` are for the administrator (ADR 0011).
- `src/http/auth.ts`: accepts the administrator token, a session token or a machine token; without one only `/health`, `POST /auth/sign-in`, `/openapi.json` and the public methods of `/api` are open.
- `src/http/cors.ts`: answers browsers of the origins in `CORS_ORIGINS`; none by default.
- `src/http/body.ts`: checks a request body against the shape a route expects. `request-log.ts` logs method, path, status and time, never the query, headers or body.
- `src/http/errors.ts`: the JSON 404 and error handlers. Every error answers `{"error":{"message":...}}`. What the core refuses answers 400, 404, 409 or 503 with its own message (names, never record values) and `fields` for invalid records; anything else gives the status text only.
- `src/http/shutdown.ts`: closes the server, then cuts connections that outlive the time limit.
- `src/config.ts`: the only place that reads environment variables.
- `src/commands/migrate.ts`: `db:migrate`. Database work goes through the adapter from `@web-app/adapter-postgres`; the API holds no Knex or SQL.
- `dev` and `db:migrate` run the source of workspace packages (`--conditions=source`); `start` runs their `dist/`.
- Tests sit next to the code as `*.test.ts`; the build compiles them too and they run from `dist/`. `e2e/` runs the built programs. `src/commands/benchmark.ts` is `pnpm run benchmark`.

## Invariants

- A new environment variable is added to the root `.env.example`, with a safe development default, in the same change. `dev` loads that file, then `.env`; `start` loads neither.
- Relative imports end in `.ts`; the compiler rewrites them to `.js`.
- Only erasable TypeScript syntax (no `enum`, no parameter properties), because Node strips types without compiling.
