# 0017: Direction, data safety, the next three milestones, operation and upkeep

- Status: Proposed on 2027-01-01. Nothing here is approved or built.
- Sources: [research 0008](../research/0008-repository-audit.md), [research 0009](../research/0009-comparable-systems.md), code at `2cb840e`, [plan 0014](0014-headless-cms.md), [plan 0015](0015-optimise-and-restructure.md), [requirements v1](../requirements/v1.md), counts from 23 local session transcripts.
- Everything below is a proposal unless it cites a requirement or an ADR. Code findings come from reading, not from a run.
- **Certainty** is how sure the recommendation is: high, medium or low.

## Goal and scope

Give an order of work that protects data first, then makes the system operable, then moves a schema from development to production. In: sections 1 to 6. Out: code, agent configuration changes, time and money estimates.

## 1. Direction

### What it is

A self-hosted (and later owner-run) data backend for developers, where **a schema change never loses data without saying so**: preview, confirmation, one transaction, history.

### Difference from Directus and Strapi

| Point                    | Here                                                                         | Directus                            | Strapi                          |
| ------------------------ | ---------------------------------------------------------------------------- | ----------------------------------- | ------------------------------- |
| Authority for the schema | Database, with snapshot files applied by command (ADR 0003; files not built) | Database, snapshot and apply        | Files, synced at start          |
| Change to a table        | Planned, losses counted, confirmed, one transaction (built)                  | Diff and apply between environments | Sync drops without confirmation |
| Data                     | Ordinary tables, usable without the system (N9)                              | Ordinary tables                     | Tables managed by Strapi        |
| Database layer           | Adapter contract, core holds no SQL (ADR 0005)                               | Several SQL databases               | Several SQL databases           |

Facts on the other two are in research 0009. The first two rows are the difference worth defending; the other two are not advantages today (one adapter exists).

### Not doing

- AI, agent or MCP features (owner, 2026-12-27).
- Feature parity. No GraphQL, realtime, visual flows, dashboards, page builder, localisation, components and blocks (plan 0014 already defers these).
- Polymorphic relations, a response cache, down migrations, schema sync at start (research 0009).
- Adopting tables the system did not create, in v1 (ADR 0003).
- A second database before the first release.
- An extension sandbox or marketplace.

### Decision 1: what comes first

|         | A. Breadth (plan 0014: files, publishing, events, then run anywhere) | B. Safety, operation, environments first                       |
| ------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| For     | Approved; visible features sooner                                    | Closes the ways to lose data; a real instance becomes possible |
| Against | Features pile up on an instance nobody can back up or promote        | Looks less like a CMS for longer                               |

**Proposal: B.** Certainty: medium; it depends on whether someone will run it with real data soon. It changes an approved order.

## 2. Gaps in the core, data loss first

| #   | Gap                                                                                                                                                                           | Evidence                                                                                       | Effect                                           | Fix (milestone)                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| G1  | No backup has been taken off the machine or restored with the documented commands                                                                                             | `docs/operations.md:28`                                                                        | Total loss                                       | Scripted backup and restore drill (M2, drill first in M1)                                      |
| G2  | An update carries no expected version: the last writer wins                                                                                                                   | `packages/core/src/records/write.ts:425-450`                                                   | Edits vanish silently                            | Optional expected version, refused when stale (M1)                                             |
| G3  | `confirmDataLoss` is not tied to the previewed counts. `baseVersion` tracks the schema only, so records written between plan and apply are dropped under the old confirmation | `packages/core/src/services/change.ts:64-79`                                                   | Loses more than the person saw                   | Refuse when a step loses more than confirmed (M1)                                              |
| G4  | The preview counts records only. Deleting a table or field also removes permissions, endpoint methods or field lists by cascade                                               | `packages/adapter-postgres/migrations/001-baseline.json`; `changes/planner.ts:347-359,400-419` | Access setup changes unseen                      | List those effects in the plan (M1)                                                            |
| G5  | Update and delete by filter have no limit or preview; cascade deletes are not counted; no record of who deleted                                                               | `records/write.ts:64,456-470`                                                                  | One request empties tables                       | Count preview and expected count for filter writes (M1); activity log (later, M6 of plan 0014) |
| G6  | System migrations run at start when `AUTO_MIGRATE=true`, the value in `.env.example`; nothing checks for a backup; forward only                                               | ADR 0016; `migrate/migrate.ts`                                                                 | A bad migration needs a restore nobody has tried | Off in production; upgrade test on a filled database (M2)                                      |
| G7  | No path from development to production (F13, U12)                                                                                                                             | research 0008, docs-only list                                                                  | Changes repeated by hand                         | Snapshots (M3)                                                                                 |
| G8  | A change made by hand in the database is not detected                                                                                                                         | ADR 0005 "Inspection", not built                                                               | Metadata and tables disagree                     | Drift report (M3)                                                                              |

Not data loss, but it stops a running instance: `lockTables` takes `access exclusive` with no `lock_timeout` (`adapter-postgres/src/schema/operations.ts:101-113`), so a change waits without limit and readers queue behind it; no pool or statement timeouts (research 0007); no readiness check (`apps/api/src/http/app.ts:52-54` answers `ok` without the database).

Already sound (keep): plan rebuilt under the lock, one transaction, failed change recorded, advisory lock on migrations, real foreign keys with `restrict` by default, `all_fields` flag so that an emptied field list never means "every field".

### Decision 2: how a destructive change protects data

|         | A. Bind the confirmation to the preview | B. Keep dropped objects for a while (rename, purge later)     |
| ------- | --------------------------------------- | ------------------------------------------------------------- |
| For     | Small; no new state                     | Undo without a restore                                        |
| Against | No undo                                 | Name clashes, storage, personal data kept, more planner cases |

**Proposal: A now,** B only if a real case asks. Certainty: high.

### Decision 3: detecting concurrent edits (G2)

|         | A. A system-managed version field a table may have | B. A token from the database (PostgreSQL `xmin`) |
| ------- | -------------------------------------------------- | ------------------------------------------------ |
| For     | Neutral across databases; survives restore         | No column, works on every table                  |
| Against | A migration or a change per existing table         | Adapter-specific; changes on restore or rewrite  |

**Proposal: A.** Certainty: medium.

## 3. Plan: the next three milestones

Common to all: one branch and pull request per slice, under 400 lines where it can be split; the test is written with the code and run when the owner asks; CI must pass. Undo: revert the squash commit; a released migration is only followed by a new one.

Common stop conditions: a needed ADR is not accepted; two failed fixes of one problem; a test could pass only by weakening it.

### M1. No silent data loss

| Slice                                                                                | Done when (test)                                                                                                          |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 1.1 Restore drill: dump the development database, restore into an empty one, compare | A script exits 0 only when row counts of every table match; one record is read through the API from the restored database |
| 1.2 Confirmation tied to counts (G3)                                                 | Plan, insert a record, apply with the old confirmation: 409 and the record is still there                                 |
| 1.3 Plan lists removed permissions and endpoint parts (G4)                           | Deleting a granted field: the plan names the role and the endpoint; apply matches the list                                |
| 1.4 `lock_timeout` on schema changes                                                 | With a held lock, apply answers 409 or 503 within the limit and later reads succeed                                       |
| 1.5 Stale update refused (G2; ADR)                                                   | Two updates from the same read: the second gets 409; without a version the behaviour is as now                            |
| 1.6 Filter writes need the expected count (G5; ADR)                                  | A wrong count refuses and changes nothing; cascaded rows are counted in a dry run                                         |

- Depends on: decision 2 and 3.
- Out: activity log, soft delete, record history.
- Stop when: a fix needs a table lock on every write, or 1.6 cannot count cascades without running the delete; then bring the options back.

### M2. An instance that can be run, upgraded and restored

| Slice                                                   | Done when                                                                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 2.1 Images for API and admin, production Compose file   | On an empty machine, Compose starts both and `GET /ready` answers 200                                      |
| 2.2 `/ready` checks the database and pending migrations | Database stopped: `/health` 200, `/ready` 503                                                              |
| 2.3 Pool, connect and statement timeouts                | A slow query is cut at the limit; the server keeps answering                                               |
| 2.4 Structured logs with a request id; error count      | A failed request gives one line with id, status and cause, and no value or secret (test on a known secret) |
| 2.5 Backup and restore commands, documented             | Restore into an empty database passes the comparison of 1.1                                                |
| 2.6 Upgrade test in CI                                  | A database filled at the previous release is migrated and read back                                        |
| 2.7 Limit on sign-in and public endpoints               | The request over the limit gets 429                                                                        |

- Depends on: M1.1; where it will run (question 2); a host and a domain are the owner's. A release still needs a licence (constraint 7).
- Out: high availability, Redis, Kubernetes, cloud tenancy.
- Stop when: a restore comparison differs; a new package is needed and not approved.

### M3. Development to production

| Slice                                                                     | Done when                                                                                                            |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 3.1 Stable identity for definitions (ADR, migration)                      | The same definition exported from two databases has the same key; a rename keeps it                                  |
| 3.2 Export command                                                        | Export of an unchanged database is byte-identical twice                                                              |
| 3.3 Apply through plan then apply; stale base refused                     | Round trip into an empty database: export equals the source, for every column type, default, constraint and relation |
| 3.4 `merge` mode (additions only) as default; deletions need confirmation | A snapshot lacking a table does not drop it by default                                                               |
| 3.5 Production schema lock (ADR 0003, decision 4)                         | With the lock on, `POST /schema/apply` is refused and the command works                                              |
| 3.6 Drift report                                                          | A column added by hand is listed; other tables keep being served                                                     |

- Depends on: M1.2, M1.3, M2.5; decision 4; [ADR 0028](../adr/0028-snapshots.md). Roles and endpoints follow the schema part.
- Out: merging two snapshots that diverged; moving records.
- Stop when: a round trip loses anything; identity cannot be given to existing definitions without guessing.

### After M3 (direction only)

Activity log and revisions; files; publishing; events through a transactional outbox, then webhooks; ADR 0022 when measurements ask for it; a second adapter; the cloud service. Plan 0015 waves 2 to 5 wait, except the connection settings pulled into 2.3.

### Decision 4: identity of definitions across databases

Definitions have integer ids that differ between databases; no stable key exists in `packages/core/bootstrap.json`, although ADR 0003 decision 2 requires one.

|         | A. A UUID on every definition                                                                                                        | B. Match by name, renames written in the snapshot |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| For     | Renames are certain; no hand editing                                                                                                 | No migration                                      |
| Against | Migration of system tables; existing instances get keys once, which two copies must share (copy the database, or match by name once) | A forgotten hint drops and recreates data         |

**Proposal: A,** before the first release. Certainty: high.

## 4. Operation

No staging or production exists (`docs/operations.md:3`). This is what must hold.

| Area          | Rule                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy        | Immutable image per commit, tagged; configuration from the environment; staging first with a copy of production data; then `/ready` and one real read                                              |
| Migration     | Back up, then `db:migrate` as its own step, then start the new version. `AUTO_MIGRATE` off in production                                                                                           |
| Rollback      | Code alone only when the release had no migration and no schema change; otherwise repair forward, or restore and say what is lost                                                                  |
| Backup        | Before each migration and destructive change, and daily; copies on another machine and account; encrypted; retention 7 daily, 4 weekly                                                             |
| Restore drill | Monthly and before a release with a migration, into an empty database, with the comparison of 1.1; record date, size and duration                                                                  |
| Logs          | JSON lines to standard output: time, request id, method, path, status, duration; never query, headers or body                                                                                      |
| Metrics       | Request rate, 5xx rate, latency, pool in use, database size and free disk, age of the last good backup                                                                                             |
| Alerts        | `/ready` failing for 2 minutes; 5xx above 1%; disk above 80%; no good backup for 26 hours                                                                                                          |
| Security      | TLS at a proxy; database not public; application role is not a superuser; secrets outside the repository; rotate the administrator token; `CodeQL` required on `main`; dependency updates reviewed |

Incident, in order: 1. note the time and symptom; 2. stop the damage (make read-only or stop the API, keep the database); 3. take a dump before any repair; 4. read logs by request id and `sys_schema_changes`; 5. repair forward or restore; 6. verify with a real read and write; 7. write what happened and add a test. A leaked secret is rotated first and investigated second.

Open weaknesses: one static administrator token with every right; no record of user or role changes; 10 wrong passwords lock an account for 15 minutes, so anyone who knows an address can lock it (`services/auth.ts:35-36,181-205`). Security of the code has not been reviewed.

### Decision 5: how production migrates

|         | A. At start (`AUTO_MIGRATE=true`)             | B. A separate step                                             |
| ------- | --------------------------------------------- | -------------------------------------------------------------- |
| For     | One command; safe with several instances      | Backup and failure happen before the new version takes traffic |
| Against | A failed start loops; no point for the backup | One more step to document                                      |

**Proposal: B in production, A for development.** ADR 0016 allows both. Certainty: high.

### Decision 6: backup method

|         | A. Scheduled `pg_dump`                | B. Managed PostgreSQL or WAL archive with point-in-time recovery |
| ------- | ------------------------------------- | ---------------------------------------------------------------- |
| For     | Simple, portable, free of a provider  | Loses minutes, not a day                                         |
| Against | Loses up to a day; slow on large data | Cost, setup, provider                                            |

**Proposal: A to start, B once real users write data.** Certainty: medium; question 2 decides it.

## 5. The long run

| Topic                   | Rule                                                                                                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versioning              | Semantic version from the first release; `0.x` may break, with a changelog entry naming what to do. All packages are `0.0.0` and there is no tag today                                                                                                          |
| Upgrading old instances | Every released migration stays and is never edited; upgrade works from any release, tested in CI from the previous one and the oldest supported. The refusal of pre-baseline databases (`migrate/migrate.ts:40-46`) is acceptable only before the first release |
| API compatibility       | Before the first release none is promised. After: additions only within a major; a removal is announced one minor ahead                                                                                                                                         |
| Snapshot format         | Carries its format version and base version; a newer format is refused                                                                                                                                                                                          |
| PostgreSQL              | State the supported versions (N11) and test the oldest and newest in CI; today only 17                                                                                                                                                                          |
| New database            | A contract test suite for the adapter first. A database without transactional schema changes needs step-by-step progress records, because `ChangeService` refuses it today (`services/change.ts:40-42`)                                                         |
| Cost                    | Drivers: the maintainer's time (the largest), one database and one small server per environment, backup storage, CI minutes, agent tokens. No figure: nothing measured                                                                                          |

### Decision 7: API versioning

|         | A. `/v1` prefix now                | B. Decide at the first release  |
| ------- | ---------------------------------- | ------------------------------- |
| For     | No later break                     | No ceremony while experimenting |
| Against | A number with no promise behind it | One breaking change at release  |

**Proposal: B.** Certainty: medium.

### Decision 8: a second database

|         | A. Build one now to prove the contract      | B. After the first release           |
| ------- | ------------------------------------------- | ------------------------------------ |
| For     | Finds leaks of PostgreSQL in the core early | All effort on safety                 |
| Against | Doubles the work of M1 and M3               | The contract may need breaking later |

**Proposal: B.** Certainty: high.

### Routine

| When                | Tasks                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weekly (30 minutes) | Dependency and CodeQL alerts; failed backups; error log; `docs/agent-issues.md`                                                                                                    |
| Monthly             | Restore drill; minor dependency updates; database size and slow queries; remove merged branches                                                                                    |
| Quarterly           | Rotate tokens and passwords; PostgreSQL and Node minor or major; benchmark at 1 million rows against N7; check status lines of plans and ADRs; remove rules and skills nobody used |

## 6. Agent configuration

Skill calls in 23 sessions (2026-12-24 to 2027-01-01): `senior` 18, `typescript` 15, `node-runtime` 14, `staff` 13, `verify` 11, `designer` 8, `planner` 8, `researcher` 7, `tester` 1, `reviewer` 1, `dba` 0, `devops` 0, `shadcn` 0. Transcripts are outside the repository, so others cannot check these.

| Item                                                                                           | Proposal                                                               | Evidence                                                                                                  |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Guard, attribution and format hooks; deny and ask lists                                        | Keep                                                                   | Guard errors appear in transcripts (22 tool results; research 0008 counted 18 refusals by another method) |
| Guard gaps: `--no-verify`, remote branch delete, `gh pr merge`                                 | Fix, or narrow the promise                                             | research 0008 section 4                                                                                   |
| `require-verify.ts`, its tests, the stamp                                                      | Delete; record in an ADR                                               | 74 blocked turns, 44 in one day; not registered since `a99c5fb`                                           |
| `typescript`, `node-runtime`, `senior`, `staff`, `verify`, `designer`, `planner`, `researcher` | Keep; fix "CI does not start the app" in `verify`                      | Used often                                                                                                |
| `tester`                                                                                       | Merge into `senior`                                                    | 1 call; says "run them" against `workflow.md:10,21`                                                       |
| `reviewer`                                                                                     | Keep                                                                   | 1 call, but it removes the edit tools, which text cannot                                                  |
| `dba`, `devops`                                                                                | Keep, try on three requests during M1 and M2; fix `docker-compose.yml` | 0 calls, added 2026-12-31: too new to judge                                                               |
| `shadcn`                                                                                       | Delete, install again if needed                                        | 0 calls, about 3,700 lines, while the admin was built                                                     |
| `Check:` lines of rule files                                                                   | Delete                                                                 | Contradict "run only when asked"                                                                          |
| "Run only when asked", repeated in `CLAUDE.md`, rules and three skills                         | Keep in `workflow.md`, point to it elsewhere                           | research 0008 "Duplicates"                                                                                |
| `docs/agents.md` roles that do not exist; `senior` row                                         | Correct                                                                | research 0008                                                                                             |
| `skills/verify/evals/results/`, `.logs/context/`, old `.scratch/`                              | Delete with approval                                                   | ADR 0012 removed evals and the hook                                                                       |

### Decision 9: how much configuration

|         | A. Keep nine roles, fix contradictions | B. Fewer roles: merge `tester`, drop `shadcn` and the dead hook |
| ------- | -------------------------------------- | --------------------------------------------------------------- |
| For     | No relearning                          | Less to keep in step                                            |
| Against | Contradictions return                  | One role less to call by name                                   |

**Proposal: B.** Certainty: medium.

## Approvals and undo

| What                 | Needs                                           | Undo                                                |
| -------------------- | ----------------------------------------------- | --------------------------------------------------- |
| This order of work   | Owner; then plan 0014 is marked as reordered    | Edit the plan                                       |
| M1.5, M1.6, M3.1     | ADR accepted; M3.1 and perhaps M1.5 a migration | New migration or restore                            |
| Images, new packages | Owner                                           | Revert                                              |
| `.claude/` changes   | Owner, own pull request                         | Revert                                              |
| Deleting leftovers   | Owner, per list                                 | `shadcn` from Git; ignored files cannot be restored |

## For the owner to decide

1. Put data safety, operation and environments before files, publishing and events (plan 0014) and before the waves of plan 0015?
2. Will a real instance hold real data soon, where, and how much loss is acceptable: a day or minutes?
3. Give every definition a stable UUID before the first release?
4. Decided on 2027-01-01: a snapshot carries schema, roles and endpoints, applied apart, schema first ([ADR 0028](../adr/0028-snapshots.md), Proposed).
5. Remove the dead `Stop` hook and the `shadcn` skill, and merge `tester` into `senior`?

## M1 progress

The queue is the owner's, 2027-01-01.

| Queue item                                                          | State                 | Proof                                                                                                       |
| ------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Permissions: a missing caller is refused, a stranger is `anonymous` | Done                  | `routes/caller.test.ts` failed 3 of 3 before; `verify` exit 0, 707 tests, 36 e2e                            |
| Restore drill (1.1)                                                 | Done                  | `pnpm run restore-drill` on a development database: 39 tables and 312 rows match and the API reads the copy |
| Concurrent overwrite (1.5)                                          | Blocked: needs an ADR |                                                                                                             |
| Records added after the preview (1.2)                               | Waiting               |                                                                                                             |
| Preview names removed permissions and endpoint parts (1.3)          | Waiting               |                                                                                                             |

Nested creates: the server fills the parent column from the relation, outside the caller's field list; a chosen value is refused (`routes/nested-create.test.ts`). Whether that is wanted is for the owner.
