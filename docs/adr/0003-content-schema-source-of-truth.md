# 0003. Source of truth for the content schema

- Status: Accepted; [ADR 0016](0016-migrate-at-start.md) lets the API migrate the system tables at start.
- Date: 2026-12-24

## Context

Developers define content types (fields, relations, validation). The system needs one authoritative definition. It has to work for self-host and cloud, more than one database system (ADR 0001), and several API instances, and it must never change data silently.

## Options

| Option                                | How it works                                                                          | For                                              | Against                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| A. Database (as in Directus)          | Definitions are rows in system tables, edited at runtime through an API               | No redeploy; works on cloud without file access  | Changes are not reviewed in git; environments drift                                          |
| B. Code files (as in Strapi, Payload) | Definitions are files in the user's project, applied at build or boot                 | Reviewable, typed, reproducible                  | Changing a type needs a deploy; hard for cloud users; Strapi's boot sync drops data silently |
| C. Database, with versioned snapshots | As A, plus export to a file and an explicit command that applies a file to a database | Runtime editing and review in git; one authority | Needs a diff and apply engine, which is the hardest part                                     |

## Decision

Option C.

1. The database that serves the API is the authority. Snapshot files are a way to move and review changes, and are never applied at startup.
2. Every content type and field has a stable ID, so a rename is not read as a drop and an add.
3. Every change, from the API or from a snapshot, goes through the same two steps: build a plan, then apply it. A plan that loses data lists what is lost and needs explicit confirmation.
4. An instance can be locked so that only snapshot apply changes the schema, for production.
5. Only one change is applied at a time across all instances. Each instance notices a new schema version and reloads.
6. The system's own tables change through versioned migration files. Content tables change only through plans.
7. The adapter turns a neutral plan into database operations and declares whether it can apply them in one transaction.

## Consequences and risks

- PostgreSQL can roll back most schema changes in a transaction. Others (MySQL, for example) cannot, so a failed apply there can leave a partial change. The plan must record its progress.
- Document databases do not enforce a schema by themselves, so the core has to validate data rather than rely on the database.
- Editing production and then applying an older snapshot would undo the edit. Apply must compare the snapshot's base version with the database and refuse a stale one.
- Rollback restores the schema, not dropped data. Backup is still required before a destructive plan.

## Not in the first version

- Adopting existing tables that the system did not create.
- Merging two snapshots that changed independently.
- Defining content types in TypeScript. It can be added later as another way to produce a snapshot.
