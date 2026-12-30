# Plan: a headless CMS the owner can operate, built across the whole repository

- Status: Approved by the owner on 2026-12-29. M0 is being built; each later milestone starts on the owner's request. M3 and M4 are built (2026-12-30), with the public pages in the same app as the admin (ADR 0019). Not built: search and SSR pages (FW3), a rate limit on public endpoints, and editing a field in the admin.
- Date: 2026-12-29
- Sources: [research 0003](../research/0003-headless-cms.md), [frontend plan](0013-frontend.md), [frontend requirements](../requirements/frontend.md), [data engine requirements](../requirements/v1.md)
- It replaces the order of [plan 0007](0007-directus-like-roadmap.md) and [plan 0010](0010-mvp.md). The principles of plan 0007 stay.

## Goal

The owner's words: "Bổ sung plan yêu cầu làm song song cả repo từ backend,server,application đến frontend web. Mục tiêu cuối là bản giống strapi, directus, cms, headless cms. Tôi có thể thao thác được". In English: plan the whole repository to be built in parallel, from backend, server and application to the web frontend; the goal is a headless CMS like Strapi and Directus, one the owner can operate.

"Like them" means the same core concepts, with our own design and names. Nothing is copied from them (`.claude/rules/legal.md`). It does not mean feature parity.

## Scope

In: data model, content, access, files, publishing, events, the admin application, a public example site, installation and operation.

Out: AI, agent and MCP features (owner, 2026-12-27). Later, each on its own request: localisation, singletons, components and blocks, GraphQL, realtime, visual flows, dashboards, a second database, cloud service.

## Flow

At run time:

```text
browser -> admin (Next server, holds the session cookie) -> API -> adapter -> PostgreSQL
                              through sdk
```

The public site takes the same path with a read-only machine token or anonymous read.

For one feature, a vertical slice:

1. Requirement and acceptance criteria; an ADR first when a system table or a boundary changes.
2. API with tests (`core`, adapter, `apps/api`).
3. `sdk`, with an end-to-end test against the real API.
4. Admin screen, with a browser test.
5. `verify`, pull request, CI, squash merge, delete the branch.

A slice over 400 lines is cut between steps 3 and 4.

## Working in parallel

"In parallel" means every milestone moves backend, packages, frontend and operation together, so each one ends in something the owner can use.

Inside a milestone the API contract is merged first. After that, work on separate folders may run in separate sessions, each on its own branch from `main`. Two sessions never write the same files, and there are no subagents (ADR 0009). With one maintainer, two open branches at once is the sensible limit.

## Milestones

| #   | Milestone           | Backend and server                                                                 | Frontend                                      | The owner can then                                       | Needs first                             |
| --- | ------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------- | --------------------------------------- |
| M0  | One flow            | One `dev` command; `smoke` in CI                                                   | Browser test setup                            | Start everything with one command                        | -                                       |
| M1  | Sign in and content | Administrator role (F3)                                                            | Sign-in (F5), record list and forms (F6)      | Log in and create, edit, delete records                  | M0                                      |
| M2  | Model and access    | What the screens lack in the API                                                   | Schema editor (F7), users, roles, tokens (F8) | Create a table and a role without curl                   | M1                                      |
| M3  | Content fields      | Created and updated time and user; enum, email, slug, time; field label and widget | Matching form inputs                          | Model a blog post properly                               | ADR, migration                          |
| M4  | Public content      | Public read, endpoints defined at run time, OpenAPI, CORS                          | `apps/web` with SSG and ISR (F9)              | See published data on a website                          | ADR 0014 accepted; design of `apps/web` |
| M5  | Files               | Upload, metadata, storage adapter, access                                          | Media screen, file field                      | Upload an image and show it                              | ADR                                     |
| M6  | Publishing          | Draft and publish, revisions, activity log                                         | Status, history, restore                      | Write a draft, publish, undo                             | ADR                                     |
| M7  | Events              | Events after commit, webhooks                                                      | Webhook screen; site revalidation             | Publish and see the site update                          | ADR                                     |
| M8  | Run it anywhere     | Images for API and admin, Compose, `/ready`, request limits, backup and restore    | -                                             | Install on a server from one Compose file and restore it | License (ADR); M8 before any release    |

M8 can move earlier if the owner wants to try the product on a server.

## Slices of M0 to M2

One branch and pull request each. Undo: revert the squash commit; a released migration is only followed by a new one.

| #    | Slice                                       | Done when                                                                                 |
| ---- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| M0.1 | `pnpm run dev` runs database, API and admin | Ports 3000 and 3001 answer; a change in `sdk` reaches the running admin without a restart |
| M0.2 | Browser tests of the admin in `e2e`         | CI opens the built admin and checks its page; a broken page fails it                      |
| M0.3 | `smoke` in CI                               | The `verify` job runs it                                                                  |
| M1.1 | Administrator role (F3)                     | Such a session passes `/schema`; a machine token of the same user gets 403                |
| M1.2 | Sign-in, cookie, forwarder (F5)             | UI1, UI6 and UI7 pass in a browser test; no response body holds the session token         |
| M1.3 | Record list with filter, sort, pages (F6)   | UI2 passes in a browser test                                                              |
| M1.4 | Create, edit, delete (F6)                   | UI3 passes; a refused value is shown on its field                                         |
| M2.1 | Schema editor with plan and confirm (F7)    | UI4 and UI5 pass                                                                          |
| M2.2 | Users, roles, permissions, tokens (F8)      | A role made in the admin limits a user's API call                                         |

M3 to M8 are cut into slices when their ADR or design is written; a milestone starts on the owner's request.

M0.1 also needs a way to rebuild `sdk`, `fields` and `validation` on change. A new package needs the owner's approval.

## Risks

| Risk                                          | Likelihood | Cost                                    |
| --------------------------------------------- | ---------- | --------------------------------------- |
| The scope is years of work for one maintainer | High       | Milestones left half done               |
| No license                                    | Certain    | Nobody else may use it; no release      |
| Screens without browser tests                 | High       | A sign-in fault or token leak passes CI |
| Parallel branches change the same contract    | Medium     | Rework                                  |
| IDs differ between databases (ADR 0008)       | Certain    | Snapshots stay blocked                  |

## For the owner to decide

1. Done on 2026-12-29: the order M0 to M8.
2. Accept ADR 0014 before M4.
3. License, before M8. Not legal advice.
4. Make `CodeQL` a required check of the `protect-main` ruleset (only the owner can).
