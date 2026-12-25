# web-app

Headless backend for developers. Self-host it or use the hosted cloud.

> The project is at an early stage: the API only answers a health check.

## Requirements

- Node.js 26.13.1 or later 26.x
- pnpm 12.26.0
- Docker with Compose, for PostgreSQL

## Getting started

```sh
pnpm install
pnpm --filter @web-app/api dev
curl http://localhost:3000/health
```

The server does not start without `ADMIN_TOKEN` (at least 32 characters); put one in `.env`, as `.env.example` shows. Every path except `/health` needs it as `Authorization: Bearer <token>`. It grants everything, so until users and permissions exist the server is for development only.

## Database

```sh
docker compose up -d --wait
pnpm --filter @web-app/api db:migrate
```

`db:migrate` creates the system tables, or upgrades them to this version. It changes nothing when they are current, and never runs by itself. Back up a production database before running it.

Development defaults come from `.env.example`. To override one, put it in a `.env` file at the root; for example `PORT=8080`.

## Checks

`pnpm run verify` runs all of these in order and keeps the output short:

```sh
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run smoke
```

## Layout

- `apps/api`: the HTTP API
- `tooling/typescript`, `tooling/eslint`: configuration shared by the root and the apps

## Stack

pnpm workspaces, TypeScript, Express 5. PostgreSQL through Knex, with other SQL and NoSQL databases later. Decisions are recorded in [docs/adr](docs/adr).

## License

No license has been chosen yet.
