# Plan: restructure the backend and get it running end to end

- Status: Approved by the owner on 2026-12-27.
- Progress on 2026-12-28: S1, S2 and S3 are committed on local branches, not pushed, so CI has not run. The owner accepted ADR 0013; S4 and S5 are committed.
- Date: 2026-12-27
- Designs: [use cases and model](../design/0002-use-cases-and-model.md), [architecture](../design/0003-architecture.md), both approved.

This plan comes before [plan 0010](0010-mvp.md), which waits until the model is right.

## Goal

A backend in the agreed structure and model that runs the whole first-run flow of design 0002. It has to work; it does not have to be fast yet.

## Scope

| In                                        | Out                                                              |
| ----------------------------------------- | ---------------------------------------------------------------- |
| Layered folders, classes, DI, zod package | Interface, AI, license, custom endpoints                         |
| The 3NF model, fields on `sys_users`      | CORS, OpenAPI, anonymous read, new field types                   |
| One end-to-end test of UC1-UC11           | Performance work: shared cache loads, parallel reads, load tests |

## Constraints

| Constraint                                                                                | Source                      |
| ----------------------------------------------------------------------------------------- | --------------------------- |
| Layered design; no hexagonal, CQRS or microservices                                       | Owner                       |
| Knex and SQL only in the adapter                                                          | ADR 0005, lint              |
| No decorators, `enum`, parameter properties or runtime `namespace`; imports end in `.ts`  | [Node TypeScript][node-ts]  |
| Outside data is checked by zod; types come from `z.infer`; `as` needs a stated reason     | Owner, lint                 |
| No new package besides `awilix`; no schema change at startup                              | Owner, ADR 0003             |
| No test is weakened. A test changes only where an approved step changes what it describes | `.claude/rules/workflow.md` |

## What is used where

| Need                 | Use                                                                 | Where                                | Reference                   |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------ | --------------------------- |
| Input validation     | `@web-app/validation`: `check`, `parse`, `z.infer`                  | routes, services, config, JSON files | [zod][zod]                  |
| Internal variants    | Discriminated unions, exhaustive `switch`, `value is T` when needed | logic                                | [Narrowing][ts-narrow]      |
| Dependency injection | `awilix` ^14, `PROXY` mode, `strict: true`, singletons              | `apps/api/src/services.ts` only      | [awilix][awilix]            |
| Classes              | One constructor object, `#private` fields                           | services, cache, adapter             | [Node TypeScript][node-ts]  |
| Pure logic           | Plain functions                                                     | filter, column types, validation     | -                           |
| Route errors         | `async` handlers; Express passes rejections to one error handler    | `http/errors.ts`                     | [Express errors][express]   |
| Package entry        | `exports` with the `source` condition; one public `index.ts`        | every package                        | [Node packages][node-pkg]   |
| Shared versions      | `catalog:` for versions, `workspace:*` for our packages             | manifests                            | [pnpm catalogs][pnpm]       |
| One change at a time | Transaction advisory lock (in the code today)                       | adapter                              | [PostgreSQL locks][pg-lock] |
| System tables        | Knex migrations with our JSON files                                 | adapter                              | [Knex migrations][knex]     |
| Password hashing     | Asynchronous `scrypt`, which runs on the worker pool                | security                             | [Event loop][loop]          |
| Blocking work        | No `*Sync` call while serving requests                              | everywhere                           | [Event loop][loop]          |

`core` does not import `awilix`: a service takes one object of its dependencies, which `PROXY` mode can build and a test can build by hand. The `awilix` documentation advises keeping application code free of the container type.

## Steps

Each step is one branch and one pull request, ends with `pnpm run verify` exit 0, and is undone by reverting its pull request.

### S0. Land what is done

| Task                                                | Done when                    |
| --------------------------------------------------- | ---------------------------- |
| Commit the document cleanup and designs             | A pull request with green CI |
| Commit `packages/zod` separately                    | A pull request with green CI |
| Add `packages/zod` to the table in root `CLAUDE.md` | The owner approved the edit  |

`packages/core/bootstrap.json` has a change of format only and stays out of both.

### S1. End-to-end test of the current program

| Task                                                                                | Done when                                      |
| ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| A test migrates an empty database, starts the built API and runs UC1-UC11 over HTTP | It passes on the code before any restructuring |
| Each use case has one accepted and one refused call, as listed in design 0002       | Refused calls check the status                 |

This test protects the following steps.

### S2. Move files into the layers

| Task                                                                 | Done when                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| Move and rename as in design 0003, section 2; no change of behaviour | Same test count; test files differ only in import paths |
| Fix paths the type checker does not see                              | S1 passes, so the built program migrates and starts     |

Paths to fix: `../bootstrap.json` (`system-model.ts`, `schema.test.ts`), `../migrations/` (`migrate.ts`), `exports["./testing"]`, `setupFiles` in `vitest.config.ts`, and the `dev` and `db:migrate` scripts.

### S3. Services as classes, with DI

| Task                                                                       | Done when                                                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------- |
| `pnpm --filter @web-app/api add awilix` (approved by the owner 2026-12-27) | Manifest and lockfile committed; license check passes     |
| The six services of design 0003 replace the factory functions              | Assertions in existing tests are unchanged                |
| `services.ts` builds the container; closing it closes the adapter          | A missing registration fails a test; shutdown test passes |
| The caller is a required argument; the `everything` default goes           | Leaving it out does not typecheck                         |

A missing registration is found when the program runs, not by the type checker, so S1 must resolve every service.

### S4. The new model

| Task                                                                    | Done when                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------- |
| S4a. ADR that supersedes ADR 0008, and the permissions part of ADR 0011 | The owner accepted it                              |
| S4b. Definition and history tables                                      | Migration on an empty database works; S1 passes    |
| S4c. Identity and access tables                                         | All cases of `permissions.test.ts` pass; S1 passes |

- Needs the owner's approval before S4b: migrations 001-003 are rewritten, which deletes the development database; tests that describe the old system tables are rewritten.
- Public API answers stay as they are unless the ADR says otherwise.

### S5. Fields of your own on `sys_users`

| Task                                | Done when                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| The rules of design 0003, section 4 | A field is added, written, read through `me` and deleted; `password_hash` is never returned |

## Decisions still open

The plan assumes these proposals until the owner says otherwise.

| Question                      | Proposal                                                                    | Needed before |
| ----------------------------- | --------------------------------------------------------------------------- | ------------- |
| Keep check constraints?       | Keep, in a `sys_checks` table: the code has them and dropping is extra work | S4a           |
| Who is the administrator?     | The token from the environment, as today                                    | S4a           |
| Keys other than integer `id`? | Not now                                                                     | S4a           |

## Main risk

S4 rewrites the model, the planner and many tests at once. S1 catches a change of behaviour, but not every refused case. Review S4b and S4c test by test.

[node-ts]: https://nodejs.org/docs/latest-v26.x/api/typescript.html
[node-pkg]: https://nodejs.org/docs/latest-v26.x/api/packages.html
[loop]: https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop
[awilix]: https://github.com/jeffijoe/awilix
[zod]: https://zod.dev/basics
[ts-narrow]: https://www.typescriptlang.org/docs/handbook/2/narrowing.html
[pnpm]: https://pnpm.io/catalogs
[express]: https://expressjs.com/en/guide/error-handling.html
[pg-lock]: https://www.postgresql.org/docs/current/explicit-locking.html
[knex]: https://knexjs.org/guide/migrations.html
