# 0001. Product and stack

- Status: Accepted
- Date: 2026-12-24

## Context

We are building a headless backend inspired by Directus and Strapi. Its users are developers who install it as an open-source project. They can self-host it or use a cloud service run by the project owner.

## Decision

- Repository: a monorepo using pnpm workspaces, without Turborepo.
- Language: TypeScript (`strict`, ESM). JavaScript is also allowed.
- HTTP: Express 5.
- Database: PostgreSQL first, accessed through Knex. More SQL and NoSQL systems are a goal, so the core depends on a database-neutral adapter interface, and Knex stays inside the SQL adapter.
- Local development: Docker Compose runs the database.
- Quality tools: Vitest, ESLint (flat config), Prettier.

## Consequences

- Self-host and cloud run the same code base. Configuration comes from the environment, and installation has to be simple for someone outside the project.
- The adapter boundary costs extra design work before a second database exists. NoSQL support may limit what the core can assume, such as joins, transactions and fixed schemas.
- The repository is public, so no secret may ever be committed.

## Not decided here

Each of these needs its own ADR before code depends on it:

- Open-source license, including what it allows others to do with a competing hosted service.
- How the cloud service isolates customers (one instance per customer, or multi-tenant).
- Content modeling, API styles (REST, GraphQL), authentication and permissions, admin UI, extension system.
