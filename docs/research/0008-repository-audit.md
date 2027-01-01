# 0008: Repository audit: what works, what was decided, what was redone, agent configuration

Read on 2027-01-01 at commit `2cb840e`. Nothing here is approved. No product code or agent configuration was changed.

Sources: code, test names, `git log`, `.logs/`, `.claude/`, `docs/`, the agent's memory and a topic search of 23 local session transcripts. Memory and transcripts are outside the repository, so claims from them cannot be checked by another reader. Line numbers are those of `2cb840e`.

Run for this report: the guard's `judge()` and the attribution check on sample command text (nothing executed), `gh pr view 44`, `docker compose ps`, `GET /health`. `verify`, tests, lint and build were **not** run.

## Main points

1. The engine, REST API, users, permissions, endpoints, admin and public pages work: CI passed on pull request 44, merged as `2cb840e`.
2. The `Stop` hook is no longer registered, but its file, its tests, its stamp and ADR 0012 still describe it as active.
3. The guard lets through several commands that reach a remote or skip the commit checks.
4. Most status lines of plans, and several of ADRs and designs, no longer match the code.
5. The largest rework: the system model was rebuilt twice, and on 2026-12-30 the `Stop` hook blocked 44 turns while the rules forbade unasked checks.

## 1. What the system can do

### Works (covered by tests that CI ran on `2cb840e`)

| Capability                                                         | Evidence                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Install on an empty database, migrate at start                     | `apps/api/e2e/flow.test.ts:110`, `:280`; `packages/core/src/kernel/modules.ts:10-31` |
| Create and change tables with preview, data loss confirmation      | `flow.test.ts:141`, `:155`; kinds in `packages/core/src/changes/requests.ts`         |
| Relations (one, many, many to many), unique, indexes, checks       | `flow.test.ts:174`, `:196`; `packages/core/src/database/adapter.ts:54-64`            |
| Records: CRUD, filters, sort, pages, relations, total              | `flow.test.ts:246`, `:261`; `apps/api/src/routes/data.test.ts`                       |
| Users, sessions, machine tokens, roles down to rows and fields     | `flow.test.ts:216`, `:226`, `:237`; `apps/api/src/routes/permissions.test.ts`        |
| Endpoints defined at run time, public `get`/`post`, OpenAPI, CORS  | `apps/api/src/routes/endpoints.test.ts`; `apps/api/src/http/app.ts:26-50`            |
| Admin: sign in, records, tables and fields, users, roles, endpoint | `apps/api/e2e/admin.test.ts:143-422`                                                 |
| Public pages under `/site`                                         | `apps/api/e2e/site.test.ts`; `apps/web/app/site/`                                    |
| SDK, benchmark                                                     | `apps/api/e2e/sdk.test.ts:67`, `benchmark.test.ts:10`                                |

Code and log differ here. `.logs/test-built.log` (01-01 15:12) has 700 tests passed, but `.logs/smoke.log` of the same run fails: "the database was made by an older, unreleased version". The cause is the local development database, which predates the baseline migration (`packages/adapter-postgres/src/migrate/migrate.ts:40`). CI passed `smoke` on a new database. The API did not answer on port 3000 when checked.

### Half done

| What                                | State                                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Write hooks (ADR 0015)              | The mechanism exists (`records/hooks.ts`, `kernel/registry.ts`). `apps/api/src/main.ts` passes no module, so only `services.test.ts:163` registers one  |
| Adapter capabilities (ADR 0005)     | Three declared (`adapter.ts:15-19`); only `transactionalSchemaChanges` is read (`services/change.ts:40`). `CLAUDE.md:53` says core assumes none of them |
| Schema changes in the admin         | No screen for rename, type change, relations, indexes or constraints, nor for label and display column (`docs/plans/0016-metadata-model.md:31`)         |
| Classes through DI (ADR 0024)       | Services are `awilix` singletons (`apps/api/src/services.ts`). System tables are still read from the database; no pool or timeout settings              |
| Optimisation plan 0015              | Wave 0 and the move of `fields` are done; waves 2 to 5 are not                                                                                          |
| Stated PostgreSQL versions (v1 N11) | CI and Compose use 17; no document states the supported versions                                                                                        |

### Only in documents

| What                                              | Where promised                                               |
| ------------------------------------------------- | ------------------------------------------------------------ |
| Schema snapshots, export and apply by command     | `CLAUDE.md:54`, ADR 0003, `docs/requirements/v1.md:25` (F13) |
| Lock that allows only snapshot apply (production) | ADR 0003, decision 4                                         |
| Report of drift between database and definitions  | ADR 0005, "Inspection"                                       |
| Search page (FW3), rate limit, field editing      | `docs/plans/0014-headless-cms.md:3`                          |
| Files, publishing, revisions, webhooks, images    | plan 0014, M5 to M8                                          |
| `/ready`, application images, license             | `docs/plans/0010-mvp.md`; no `Dockerfile` or `LICENSE`       |
| Redis cache and pub/sub                           | ADR 0023 (Proposed)                                          |
| Metadata revision and snapshot cache              | ADR 0022 (Proposed); no `sys_meta`                           |
| API as modules, `<name>.<kind>.ts`                | ADR 0025 (Proposed); no such file                            |

## 2. Decisions

### In force

| Decision                                                      | Source, date                       | Note                                                  |
| ------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| pnpm monorepo, TypeScript, Express 5, PostgreSQL through Knex | ADR 0001, 12-24                    |                                                       |
| Database is the authority for content schema; plan then apply | ADR 0003, 12-24                    | Changed by 0016 for system tables                     |
| Adapter contract; only the adapter holds SQL                  | ADR 0005, 12-25                    |                                                       |
| Users, sessions, tokens; `scrypt`; lock after 10 failures     | ADR 0006, accepted 12-26           | `disabled` is now `is_disabled`                       |
| One agent, no subagents, branches and pull requests           | ADR 0009, 12-25                    | Nine roles since 0027                                 |
| gitleaks, CodeQL, jscpd, 400-line warning                     | ADR 0010, 12-26                    |                                                       |
| Roles and permissions                                         | ADR 0011, accepted 12-26           | Model part replaced by 0013; anonymous access by 0014 |
| No context hook, no skill evals, git only on request          | ADR 0012, 12-27                    | Its "`Stop` hook stays" is no longer true             |
| No AI, agent or MCP features in the product                   | plans 0010 and 0014; owner, 12-27  | No ADR                                                |
| Endpoints at run time                                         | ADR 0014, 12-29                    |                                                       |
| Kernel and model classes                                      | ADR 0015, 12-29                    |                                                       |
| `AUTO_MIGRATE` for system tables                              | ADR 0016, 12-29                    |                                                       |
| Number bounds; `float`                                        | ADR 0017, 0018, 12-29              | Their migrations 004 and 005 are now in the baseline  |
| One Next.js app; cookie on the admin origin                   | ADR 0019, 12-29                    | Still lists `packages/fields`, removed by `8e23f3c`   |
| Administrator role                                            | ADR 0020, 12-29                    |                                                       |
| Content fields                                                | ADR 0021, 12-29                    |                                                       |
| Metadata model, baseline migration, `is_` names               | ADR 0026, 12-31                    |                                                       |
| `dba` and `devops` roles                                      | ADR 0027, 12-31                    |                                                       |
| Validation package is the only way into zod                   | design 0004, 12-29                 |                                                       |
| Order of product work M0 to M8                                | plan 0014, 12-29                   |                                                       |
| Run checks and reviews only when asked                        | `22adfdd`, 12-29; `workflow.md:21` |                                                       |

Proposed, not decided: ADR 0022 to 0025. ADR 0004 and 0007 were never written; ADR 0008 line 6 reserves them for a plan that was removed.

### Replaced

| Old                                        | Replaced by                              | Is the old record marked?                                 |
| ------------------------------------------ | ---------------------------------------- | --------------------------------------------------------- |
| ADR 0002 (helper agents)                   | ADR 0009                                 | Yes                                                       |
| ADR 0008 (system model)                    | ADR 0013, 12-28                          | Yes                                                       |
| ADR 0009, context hook                     | ADR 0012                                 | No (`0009:24` still states it)                            |
| ADR 0012, `Stop` hook stays                | `a99c5fb`, 12-31                         | No, and no ADR                                            |
| ADR 0013, table list and key/value options | ADR 0026                                 | No (`0013:3` says Accepted only)                          |
| ADR 0019, two apps                         | its own section "Changed on 2026-12-29"  | Yes                                                       |
| Plans 0007 and 0010, order of phases       | plan 0014                                | No (`0007:3` "Phase 1 is being built", `0010:3` Proposed) |
| `packages/zod` (`5de990e`, 12-28)          | `packages/validation` (`b608aee`, 12-29) | Design 0004                                               |
| `apps/admin` (`aa251a6`, 12-29)            | `apps/web` (`006f951`, 12-30)            | Yes in ADR 0019, no in `docs/requirements/frontend.md:17` |
| `packages/fields` (`aa251a6`)              | moved into `apps/web` (`8e23f3c`, 12-31) | No                                                        |

### Status lines that no longer match

| Document                                  | Says                                        | Actual                                           |
| ----------------------------------------- | ------------------------------------------- | ------------------------------------------------ |
| `docs/plans/0016:3`, `:23`                | committed locally, nothing pushed           | merged as `2cb840e` (pull request 44), CI passed |
| `docs/design/0015:3`                      | nothing is built                            | built in `2cb840e`                               |
| `docs/plans/0012`, steps                  | K3 "Next", K4 "Later"                       | hooks, bounds and endpoints are built            |
| `docs/plans/0013:37`                      | F9 waiting                                  | `apps/web/app/site/` exists                      |
| `docs/plans/0015:24`                      | merge of `fields` waits                     | done in `8e23f3c`                                |
| `docs/plans/0011:4`                       | S1 to S3 not pushed                         | merged in `44d520f`                              |
| `docs/plans/0010:79`                      | the API never migrates at start             | ADR 0016 allows it                               |
| `docs/design/0008:3`                      | Proposed                                    | ADR 0019 accepted and built                      |
| `docs/requirements/v1.md:3`, `:29`, `:72` | Draft; hooks and admin after v1             | both are built                                   |
| `llms.txt`                                | "with a frontend being built", no plan 0016 | admin and site exist                             |

## 3. Mistakes and repeated work

| Problem                                                      | Evidence                                                                                           | Cause                                                                                                                               | Now                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `Stop` hook blocked turns again and again                    | 74 blocks in transcripts: 44 on 12-30, 13 on 12-29, 6 on 12-31; `docs/research/0004:29-30`         | It compared the whole tree with the last pass, while the rules forbade unasked `verify`                                             | Unregistered in `a99c5fb`                    |
| Checks run, or offered, without being asked                  | `8147658`, `22adfdd`; the owner's complaints of 12-28, 12-29, 12-30                                | A rule, a hook and three memory notes asked for different things                                                                    | Rule fixed; skills still differ (section 4)  |
| Deleted files without asking, three times                    | `docs/agent-issues.md:13`, `:14`, `:16`                                                            | Inferred: the approval rules name delete commands, and a move is none                                                               | Rows still say "Needs a control"             |
| Reported done without the required check                     | `docs/agent-issues.md:8`, `:10`                                                                    | Green output read as complete                                                                                                       | `verify` now fails on a skipped test         |
| Git steps beyond the request (pull request, merge, rebase)   | ADR 0012; memory notes of 12-29                                                                    | A short word read as a wider approval                                                                                               | `git.md:7`                                   |
| The owner's design replaced by the agent's own               | `docs/agent-issues.md:9`; repeated corrections in the transcript of 12-25                          | The agent kept its format                                                                                                           | `designer` skill limit                       |
| System model built three times                               | ADR 0008 (12-25), 0013 (12-28, migrations rewritten), 0026 (12-31, migrations replaced)            | Recorded: too complex and duplicated facts (ADR 0013); names repeated as text, old migrations run new code (ADR 0026)               | Development databases must be made again     |
| Packages and apps made, then folded back within days         | `zod` to `validation`, `admin` into `web`, `fields` removed (section 2)                            | Inferred: split before a second user; plan 0015 lines 5-8 now gives the test                                                        | Resolved                                     |
| Agent configuration added, then removed                      | context hook and evals (`38dce63` to `4571bec`, one day), `next-dev-loop` (`aa251a6` to `a99c5fb`) | Recorded for the hook: too much and over-engineered (ADR 0012); `next-dev-loop` needed a program that was not installed (`aa251a6`) | Partly: leftovers in section 4               |
| `services.test` timed out                                    | 5 sessions; `41fca08`                                                                              | Creating or dropping a database waits on a PostgreSQL checkpoint (up to 7.8 s, limit 10 s)                                          | Limit raised to 30 s (`services.test.ts:11`) |
| Hook error "Cannot find module package-context.ts"           | transcript of 12-26, 3 times                                                                       | The file was removed while settings of the running session still named it                                                           | Resolved                                     |
| Lint failed on files in `.scratch/`                          | `.logs/lint-before.log`; `31d3aa8`                                                                 | Temporary copies inside the repository                                                                                              | Ignored by lint                              |
| A heredoc wrote `CLAUDE.md` above the repository; 7 min lost | `docs/agent-issues.md:17`, `:18`                                                                   | A failed `cd`; a refused command not read                                                                                           | Text only                                    |

Red logs such as `.logs/red.log`, `guard-red.log`, `cache.log` and `adapter.log` are tests written before the code, not faults.

A log and the code differ: `.logs/guard-red.log` and `guard-green.log` (12-27 00:15, 100 passed) show a guard that refused `git commit --no-verify`, `-n` and changes of `core.hooksPath`. `git log` of `scripts/guard.ts` has only `38dce63` and `a99c5fb`, and neither holds that check. The version was never committed. The likely reason is the request of 12-26 to make the configuration lighter; that is an inference.

The guard refused 18 tool calls in the transcripts (recursive delete 4, env file 4, destructive SQL 3, force push 2, drop database 2, others 3). How many were false alarms was not checked.

## 4. Rules, hooks, skills

### Does not run, or does not do what is said

| Item                                       | Finding                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.claude/hooks/require-verify.ts`          | Not in `settings.json`, so it never runs. `scripts/verify.test.ts:100` still tests it, `verify.ts:66` still writes `.logs/verified`, `verify` skill `:49`, `:55` still explain the stamp |
| Guard: remote effects                      | Allowed: `git push origin --delete x`, `git push origin :x`, `gh pr merge`. `scripts/guard.ts:1-3` says what reaches a remote is refused                                                 |
| Guard: commit checks                       | Allowed: `git commit --no-verify`, `-n`, `git config core.hooksPath /tmp`                                                                                                                |
| Guard: wrapped or short forms              | Allowed: `bash -c "rm -rf x"`, `powershell -Command "Remove-Item -Recurse x"`, `Remove-Item -r -fo x` (this one is still asked by `settings.json`), `curl --json ... https://...`        |
| Guard: false alarm                         | A commit message that names `TRUNCATE` and `psql` is asked about                                                                                                                         |
| Attribution check                          | Misses `gh pr merge --body "Co-authored-by: ..."` and a message from a file (`-F`). CI checks commit messages, not pull request text                                                     |
| `format.ts`                                | Runs, but only after `Edit` and `Write` (`docs/process.md:27`)                                                                                                                           |
| gitleaks pre-commit                        | Active here: `core.hooksPath` is `.githooks` and the program is found                                                                                                                    |
| Approval prompts and the terminal tab rule | `a99c5fb` says they were not tried in a live session; not tried here either                                                                                                              |

The guard states that it is not a security boundary. The rows above matter where a document says more than that.

### Contradicts

| One side                                                               | Other side                                                                                           |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `tester` skill `:28` "Run them"                                        | `workflow.md:10`, `:21`: run only when asked                                                         |
| `docs/agents.md`, role table: `senior` ends with `verify`              | `senior` skill: run nothing unless asked                                                             |
| `verify` skill `:61` "CI does not start the app"                       | `.github/workflows/ci.yml:50-52` migrates and runs `smoke` and `e2e`                                 |
| `docs/process.md:21` try a new role on three requests before merge     | `dba`, `devops` merged untried (`docs/plans/0016:35`, `2cb840e`)                                     |
| `docs/process.md:17` one reason per pull request; `git.md:4` under 400 | pull request 44: 104 files, +6694 / -3146, model change and two new roles together                   |
| `docs/process.md:18` add a control at the second occurrence            | three unasked deletes; the rows are not updated                                                      |
| `git.md`: delete the branch after the merge                            | `origin/refactor/baseline-migration` and `origin/fix/flaky-services-test` remain, and local branches |

### Duplicates

- Attribution: `settings.json:2-6`, `block-attribution.ts`, `check-commit-messages.ts`, `git.md`. Layered on purpose.
- Delete approvals: `settings.json` `ask`, `askInTerminal` in `scripts/guard.ts:55`, the guard's own patterns, `workflow.md:36`. The first two must be changed together (`guard.ts:52-53`).
- "Run only when asked": `CLAUDE.md`, `workflow.md:21`, `senior`, `verify`, `reviewer`, three memory notes.
- Each rule file ends with a `Check:` line that `workflow.md:21` says not to run unasked.
- `senior` repeats which skills `code.md` requires.

### Out of date

| Item                                       | Finding                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `devops` skill `:22`                       | names `docker-compose.yml`; the file is `compose.yaml`                                                                                                                                            |
| `docs/agents.md:3`, `:36-46`               | proposes `architect`, `ui-designer`, `ui-developer`; none exists, `designer` was not renamed                                                                                                      |
| `docs/research/0004:29`, `:32`             | names `scripts/require-verify.ts` (it is in `.claude/hooks/`); the `cmd /c` gap is closed (`guard.ts:33`)                                                                                         |
| Leftovers, ignored by git                  | `.claude/skills/verify/evals/results/` (ADR 0012 removed evals), `.logs/context/` (removed hook), `.scratch/patch-check/` and old scripts                                                         |
| Agent memory, outside the repository       | `next-work` says plan 0016 is uncommitted; `dynamic-api` says not designed; `like-directus-strapi` says no order chosen; `done-means-tested` and `narrow-checks-while-working` still ask for runs |
| Branch `chore/env-per-package` (`a242cc9`) | one commit that is not in `main`, with no recorded decision                                                                                                                                       |

## Recommendation (a proposal)

In this order. Each needs the owner's yes; `.claude/` changes go through their own pull request.

1. Decide the `Stop` hook: remove the file, its tests and the stamp, and record it in an ADR; or register it again.
2. Decide what the guard must refuse, then close the remote delete and `--no-verify` gaps, or narrow the sentence that promises it.
3. Fix the four contradictions in skills and documents (`tester`, `verify`, `devops`, `docs/agents.md`).
4. Correct the status lines of section 2 in one documentation change, and mark ADR 0012 and 0013 as partly replaced.
5. Try `dba` and `devops` on three requests each.

## Not checked

- No test, lint, type check or build was run. "Works" rests on CI of `2cb840e` and on reading test names, not every test body.
- Signal handling, backup and restore, and load were not tried.
- Transcripts were searched by pattern, not read. Counts other than those quoted are too noisy to use.
- The shadcn skill files were not read beyond `SKILL.md`.
- Security of the product code was not reviewed.
