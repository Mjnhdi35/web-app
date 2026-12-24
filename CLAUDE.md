# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A headless backend in a Node.js monorepo, inspired by Directus and Strapi. The user has said there are further requirements that are not defined yet, so do not assume feature parity with either product.

The user writes in Vietnamese; reply in Vietnamese.

## Decided stack

- Monorepo: pnpm workspaces only. No Turborepo.
- Language: TypeScript and JavaScript.
- HTTP: Express 5.
- Database: PostgreSQL first, accessed through Knex.
- Docker is part of the setup.

## Architectural constraint: multiple databases

The project aims to support several database systems, both SQL and NoSQL. PostgreSQL is only the first. Knex covers SQL dialects only, so the core (content modeling, services, API layer) must depend on a database-neutral adapter interface, with Knex and PostgreSQL specifics kept inside a SQL adapter. Do not let Knex query builders or SQL types leak above that boundary.

## Current state

The repository has no code yet (as of 2026-12-24), so there are no build, lint or test commands.

Not yet decided: test runner (Vitest was proposed, not confirmed), content modeling approach, API styles (REST, GraphQL), auth and permissions, admin UI, which databases follow PostgreSQL. Agree on these with the user when the work first depends on them.

When scaffolding lands, add the real commands (including how to run a single test) and the package layout.
