# apps/api

## Commands

`pnpm --filter @web-app/api dev` (Node runs the TypeScript directly, restarts on change), `build`, then `start` runs `dist/`.

## Layout

- `src/main.ts`: process entry. Reads the config and listens.
- `src/app.ts`: `createApp()` builds the Express app without listening, so tests use any free port.
- `src/config.ts`: the only place that reads environment variables.
- Tests sit next to the code as `*.test.ts`; the build excludes them.

## Invariants

- Relative imports end in `.ts`; the compiler rewrites them to `.js`.
- Only erasable TypeScript syntax (no `enum`, no parameter properties), because Node strips types without compiling.
