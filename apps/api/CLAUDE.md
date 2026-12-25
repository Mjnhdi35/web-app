# apps/api

## Commands

`pnpm --filter @web-app/api dev` (Node runs the TypeScript directly, restarts on change), `build`, then `start` runs `dist/`.

`lint` checks this app alone.

TypeScript and ESLint rules come from `tooling/`; change them there, not here.

## Layout

- `src/main.ts`: process entry. Reads the config, listens, and shuts down on SIGTERM or SIGINT.
- `src/app.ts`: `createApp()` builds the Express app without listening, so tests use any free port.
- `src/errors.ts`: the JSON 404 and error handlers. Every error answers `{"error":{"message":"<status text>"}}`.
- `src/shutdown.ts`: closes the server, then cuts connections that outlive the time limit.
- `src/config.ts`: the only place that reads environment variables.
- `bootstrap.json`: the records that describe the system tables, including themselves.
- `src/database/`: the only place that uses Knex. `schema.ts` builds and checks tables from the records, `bootstrap.ts` creates them, `bootstrap-command.ts` is `db:bootstrap`, `load-table.ts` reads one table definition from the database. Its test needs `DATABASE_URL` in the shell and is skipped without it, except in CI, where the run fails (`scripts/require-database.ts`).
- Tests sit next to the code as `*.test.ts`; the build excludes them.

## Invariants

- A new environment variable is added to the root `.env.example`, with a safe development default, in the same change. `dev` loads that file, then `.env`; `start` loads neither.
- Relative imports end in `.ts`; the compiler rewrites them to `.js`.
- Only erasable TypeScript syntax (no `enum`, no parameter properties), because Node strips types without compiling.
