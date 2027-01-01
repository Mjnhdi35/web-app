# 0009. How comparable systems handle metadata, schema changes and operations

- Viewed: 2027-01-01 (every link below)
- Follows: [0003](0003-headless-cms.md) (models and feature gap), [0008](0008-repository-audit.md) (what this repository does)

## Question

How do comparable systems store metadata, change schemas, control access, cache, upgrade and move a schema to production, what do their users complain about, and which of it should this repository adopt, do differently or skip?

## Method and limits

- Read: official documentation, license files, release notes, issue titles and the opening of eight issue descriptions. No product source was read, cloned or installed (`.claude/rules/legal.md`). The request allowed source; the rule does not, so anything that only source would settle is listed as uncertain.
- Documentation pages were read through a tool that summarises them. Treat a detail as excerpt-level and open the link before a decision rests on it. Pages are the current ones, not pinned to a release.
- Complaints are the issues with the most +1 reactions, plus searches on titles. This favours old, popular requests and says nothing about how often a problem occurs. Issues were not reproduced.
- **Fact** = a linked source says it. **Inference** = drawn here. **Uncertain** = not found or not verified.
- Verdicts are proposals. Nothing here is decided.

## The systems

| System    | Latest release seen            | License                                                                                         | Why surveyed                                                                                                                        |
| --------- | ------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Directus  | v12.8.0 (2026-12-21)           | MSCL-1.0-GPL: competing use forbidden, GPL-3.0 after four years                                 | Requested. Database is the authority, as here                                                                                       |
| Strapi    | v5.68.0 (2026-12-23)           | MIT outside `ee/` directories; `ee/` has its own license                                        | Requested. Files are the authority                                                                                                  |
| Payload   | v3.97.0 (2026-12-16); 4.0 beta | MIT                                                                                             | Chosen: code is the authority, TypeScript and PostgreSQL, close to the idea in [plan 0016](../plans/0016-metadata-model.md) line 37 |
| Hasura v2 | v2.51.11 (2026-12-29)          | Apache-2.0 for `v2/server`, `cli`, `console`; MIT for the rest of `v2/`; some features are paid | Chosen: metadata export and apply between environments, and row and column permissions                                              |

Not chosen: NocoBase. Its license file (updated 2026-11-16) is its own agreement for version 3 and later, and it is a no-code application builder, further from a headless backend for developers.

License sources: [Directus](https://github.com/directus/directus/blob/main/license), [Strapi](https://github.com/strapi/strapi/blob/develop/LICENSE), [Payload](https://github.com/payloadcms/payload/blob/main/LICENSE.md), [Hasura README](https://github.com/hasura/graphql-engine#licenses), [NocoBase](https://github.com/nocobase/nocobase/blob/main/LICENSE.txt). Legal effect and patents were not checked.

Directus 12 (2026-06-10) also turned on license enforcement: without a license an instance runs a limited tier, where SSO and custom permission rules are not applied; a free grant covers organisations under $5M revenue and 50 employees ([release](https://github.com/directus/directus/releases/tag/v12.0.0), [licensing](https://directus.com/docs/licensing/overview), [grant size](https://directus.com/oig)).

## 1. Where metadata lives and how it stays in step with the tables

**Facts**

- Directus keeps its settings in `directus_` tables (`directus_collections`, `directus_fields`, `directus_relations`). It introspects an existing database, and extra metadata and relations are configured on top ([collections](https://directus.com/docs/guides/data-model/collections)).
- Strapi defines content types in `schema.json` files in the project ([models](https://docs.strapi.io/cms/backend-customization/models)). At start it runs pending migrations, syncs the tables to the files and stores the new schema as the reference for the next start. It drops tables and columns it once managed and no longer finds, and leaves tables it never managed ([migrations](https://docs.strapi.io/cms/database-migrations)).
- Payload is defined by its configuration in code. In development, Drizzle "push" applies it to the database; production uses migration files ([migrations](https://payloadcms.com/docs/database/migrations), [Postgres](https://payloadcms.com/docs/database/postgres)).
- Hasura keeps metadata in an `hdb_catalog` schema of a metadata database, apart from the data ([downgrading](https://hasura.io/docs/2.0/deployment/downgrading/)). Changing a table behind its back leaves metadata "inconsistent"; objects are listed, reloaded or dropped with commands ([inconsistencies](https://hasura.io/docs/2.0/migrations-metadata-seeds/resolving-metadata-inconsistencies/)).

**Inference:** all four assume that their tool is the only thing changing managed tables. Only Hasura documents a named state and commands for the case where that is false.

**Uncertain:** how Directus reacts to a column changed by hand; how Strapi's stored reference is compared.

**Verdicts**

- Adopt: a visible drift state. This repository plans a drift report and has none ([0008](0008-repository-audit.md), docs-only list). Report which managed object differs and why; serve the rest.
- Do differently from Hasura: no command that drops all inconsistent metadata. It also removes permissions (request to keep them: [hasura#8467](https://github.com/hasura/graphql-engine/issues/8467), open). Repair should go through the plan step, which lists losses.
- Skip Strapi's sync at start. ADR 0003 and constraint 3 already forbid it, and the documented drop without confirmation supports that.

## 2. Schema changes, migrations and failure halfway

**Facts**

- Directus: snapshot, then diff on the target, then apply, for administrators. The diff carries a hash of the target, which apply checks; `force` skips the check. A diff between different versions or database vendors is refused unless forced. `merge` mode omits deletions, the default `mirror` includes them ([API](https://directus.com/docs/api/schema), [tutorial](https://directus.com/docs/tutorials/migration/promoting-changes-between-environments-in-directus)).
- Strapi: each user migration runs in a transaction; there are no down migrations; schema sync drops without a warning; `forceMigration: false` skips drops and stops tracking what was skipped. The page calls migrations experimental ([migrations](https://docs.strapi.io/cms/database-migrations)). In the builder, renaming a field keeps the data, changing its type in the same edit recreates it empty, and renaming a content type's API ID creates a new table ([builder](https://docs.strapi.io/cms/features/content-type-builder)).
- The two Strapi pages differ on deletion: the migrations page says deleting a content type drops its table and data; the builder page says the data stays in the database. Both are recorded; neither was tried.
- Payload: `migrate:create` writes SQL to review; each migration runs in a transaction where enabled; `down`, `reset` and `fresh` exist, and `fresh` drops everything. Push and migrations must not be mixed on one database ([migrations](https://payloadcms.com/docs/database/migrations)).
- Hasura: SQL migrations with optional `down.sql`; `migrate status` compares local files with the database ([manage migrations](https://hasura.io/docs/2.0/migrations-metadata-seeds/manage-migrations/)). Migrations run in a transaction, so `CREATE INDEX CONCURRENTLY` cannot be used ([hasura#2939](https://github.com/hasura/graphql-engine/issues/2939), open since 2019; the statement is the issue author's). Replacing metadata is refused on inconsistency unless explicitly allowed ([API](https://hasura.io/docs/2.0/api-reference/metadata-api/manage-metadata/)).

**This repository:** `ChangeService.apply` checks the plan's base version, locks the tables, rebuilds the plan under the lock, requires `confirmDataLoss`, runs every step in one transaction and records a failure (`packages/core/src/services/change.ts:53-111`). System migrations run in one transaction under an advisory lock (`packages/adapter-postgres/src/index.ts:23,44-48`).

**Inference:** on these points the repository already does what the Directus hash does and more than the others document. Its single transaction shares Hasura's limit: an index cannot be built without blocking writes.

**Uncertain:** whether Directus `apply` is all-or-nothing (no page says so; [directus#28505](https://github.com/directus/directus/issues/28505), closed, reports a partial column after a blocked migration, title only). What Hasura does with a half-applied set of migration files.

**Verdicts**

- Keep: plan, confirm, one transaction, base version. No change.
- Adopt later: Directus's `merge` mode (apply additions only) for snapshot apply, as the safe default for production.
- Do differently: no `force` that skips the base check. Plan again instead.
- Adopt when large tables matter: a separate, non-transactional step for concurrent index builds, with its own recorded state. This needs an ADR, since ADR 0003 item 7 assumes one transaction.
- Skip down migrations. `docs/operations.md:36` already says forward only plus restore. Payload has open problems with them ([payload#14800](https://github.com/payloadcms/payload/issues/14800), title only).
- Learn from [payload#14415](https://github.com/payloadcms/payload/issues/14415) (open): migrations generated on two branches can repeat content, because the latest snapshot is picked by file name. A snapshot format here should carry its parent version and refuse a fork.

## 3a. Relations

**Facts**

- Directus: many-to-one is a column; one-to-many is a virtual field; many-to-many uses a junction collection; many-to-any adds the target collection name to the junction ([relationships](https://directus.com/docs/guides/data-model/relationships)).
- Strapi: one-to-one, one-to-many, many-to-one, many-to-many, owner and inverse side; an inverse without an owner stops the start ([models](https://docs.strapi.io/cms/backend-customization/models)).
- Payload: single, many and polymorphic relations; a join field gives the reverse direction ([field](https://payloadcms.com/docs/fields/relationship)); join tables end in `_rels` ([Postgres](https://payloadcms.com/docs/database/postgres)). Setting the delete behaviour is not possible according to [payload#11177](https://github.com/payloadcms/payload/issues/11177) (open, most reacted bug).
- Hasura asks: updating nested objects ([#1573](https://github.com/hasura/graphql-engine/issues/1573)) and polymorphic relations ([#2323](https://github.com/hasura/graphql-engine/issues/2323)), both open.

**Uncertain:** what Directus and Payload do on deletion of a related record by default.

**Verdicts**

- Keep: real foreign keys with `restrict`, `cascade` or `set_null`, default `restrict` (`packages/core/src/changes/requests.ts:90`). It answers the Payload complaint.
- Skip polymorphic (many-to-any) relations: no foreign key can guard them, and they make row filters harder. Revisit on a concrete need.

## 3b. Permissions

**Facts**

- Directus: a permission is per collection and action, with item rules, field lists, validation and presets; grouped in policies that only add; field lists merge by union and item rules by OR; a field not allowed for an item comes back as `null` ([access control](https://directus.com/docs/guides/auth/access-control)). v11 replaced the model with policies and asked for a backup first ([release](https://github.com/directus/directus/releases/tag/v11.0.0)).
- Strapi: admin roles have field-level permissions and conditions such as "own entries" ([RBAC](https://docs.strapi.io/cms/features/rbac)). For end users the page describes route and action permissions only; ownership checks are written by the developer ([users and permissions](https://docs.strapi.io/cms/features/users-permissions)).
- Payload: access functions per collection, field and row (a query condition). The local API skips access control by default ([access](https://payloadcms.com/docs/access-control/overview)).
- Hasura: per table, role and operation; row expressions, column lists, presets, checks before and after update; compiled into the SQL query ([permissions](https://hasura.io/docs/2.0/auth/authorization/permissions/)).

**Inference:** declarative row filters stored as data (Directus, Hasura, this repository) can be planned against schema changes; functions in code (Payload, Strapi) cannot.

**Verdicts**

- Keep row filters and field lists (ADR 0011). Renames already rewrite stored filters by column id.
- Keep: the row must match the role's filter after create and update, or the write is undone (ADR 0011, lines 36-37). This is what Hasura calls a check.
- Adopt later: presets (a value forced or defaulted by the role, such as the owner id). ADR 0011 lists none.
- Do differently from Payload: trusted-by-default internal calls. `queries` and `writer` here already require the access argument ([0010](0010-internal-full-access.md)); an earlier version of this line took the opposite from an out-of-date `packages/core/CLAUDE.md`. Two other weak spots are listed in 0010.
- Skip Directus's returning `null` for a hidden field: a client cannot tell it from an empty value.

## 3c. API

**Facts:** users ask for typed clients (Directus [#18121](https://github.com/directus/directus/issues/18121)), naming control (Hasura [#3320](https://github.com/hasura/graphql-engine/issues/3320)), deep filters (Strapi [#5124](https://github.com/strapi/strapi/issues/5124)) and import/export (Strapi [#744](https://github.com/strapi/strapi/issues/744)). Directus, Strapi, Payload and Hasura all offer GraphQL (product knowledge, not checked in this pass).

**Verdicts**

- Skip GraphQL and typed-client work now: REST is enough for the current stage, and SDK work is on hold.
- Consider import and export of records, after snapshots.

## 3d. Hooks and extensions

**Facts**

- Directus: `filter` hooks run before and can change or stop an operation, `action` hooks after; also init and schedule; the context carries the transaction; database cascades raise no events; sandboxed hooks exist with a reduced surface ([hooks](https://directus.com/docs/guides/extensions/api-extensions/hooks)).
- Strapi: lifecycle hooks per model; bulk Document Service methods and direct Knex use do not trigger them ([models](https://docs.strapi.io/cms/backend-customization/models)).
- Payload: hooks on collections, globals, fields and the app; data changes run in a transaction that a hook joins only when it passes `req`, otherwise it can report success for data never committed ([transactions](https://payloadcms.com/docs/database/transactions), [hooks](https://payloadcms.com/docs/hooks/overview)).
- Hasura: event triggers call a webhook at least once, possibly out of order, with no retry by default ([trigger](https://hasura.io/docs/2.0/event-triggers/create-trigger/)).

**This repository:** hooks run inside the write transaction (`packages/core/CLAUDE.md`), and no app registers one ([0008](0008-repository-audit.md)).

**Verdicts**

- Do differently from Payload: a hook should receive the transaction-bound services, so that leaving it is the deliberate act.
- Adopt: document which paths fire hooks, including that database cascades do not.
- Adopt later for webhooks: write the event in the same transaction and deliver it afterwards, at least once, with an id for duplicates. That Hasura itself works this way is not confirmed by the pages read.
- Skip a sandbox for extensions until third-party extensions exist.

## 3e. Cache

**Facts**

- Directus: a data cache (off by default, TTL 5m, purge on change optional and off), a schema cache (on), a system cache that cannot be turned off; memory or Redis ([cache](https://directus.com/docs/configuration/cache)).
- Strapi: no built-in REST response cache was found; a community plugin provides one ([plugin](https://strapi.io/marketplace/plugins/@strapi-community-plugin-rest-cache)).
- Hasura: response caching is in Cloud and Enterprise only ([caching](https://hasura.io/docs/2.0/caching/overview/)).
- Payload: not found in this pass.

**Uncertain:** how Directus and Hasura tell other instances that metadata changed.

**Verdicts**

- Adopt: keep the metadata cache and the response cache apart, with the metadata one always correct. ADR 0022 (Proposed) does this with one revision raised in the writing transaction, which also covers several instances without Redis.
- Skip a response cache. Row filters make safe keys and invalidation hard, and nothing measured asks for one.

## 4. Upgrades, backup, and dev to production

**Facts**

- Directus: database migrations run automatically on upgrade; the page mentions neither backup nor downgrade ([upgrading](https://directus.com/docs/self-hosting/upgrading)). Schema moves with snapshot, diff, apply; content moves by other means. Concurrent start of several containers raced in bootstrap ([directus#23707](https://github.com/directus/directus/issues/23707), open).
- Strapi: the upgrade tool changes dependencies and runs codemods, not data; back up code and database first; no downgrade described ([upgrade tool](https://docs.strapi.io/cms/upgrade-tool)). The builder is writable only in development, so schema reaches production through the repository ([builder](https://docs.strapi.io/cms/features/content-type-builder)). `export`, `import` and `transfer` move data and replace the target's content ([data management](https://docs.strapi.io/cms/features/data-management)). Community plugins exist to sync roles and settings ([config-sync](https://www.github.com/MSACC/strapi-plugin-config-sync)).
- Payload: run `migrate` before the build, or hand migrations to the server to run at start; migrations generated in one environment can miss configuration of another ([migrations](https://payloadcms.com/docs/database/migrations)). 4.0 has a codemod and a [guide](https://payloadcms.com/docs/v4/migration-guide/v4.md).
- Hasura: the catalog upgrades when a newer server starts; downgrade is manual, and the command is not available from v2.12.1 on ([downgrading](https://hasura.io/docs/2.0/deployment/downgrading/)). Migrations and metadata are applied from git in CI ([best practices](https://hasura.io/docs/2.0/migrations-metadata-seeds/migration-best-practices/)). No in-place upgrade to v3 (DDN) exists, per search results ([upgrade guide](https://hasura.io/docs/3.0/upgrade/guide/)).

**Inference:** none of the pages read gives a tested backup and restore procedure tied to an upgrade; a backup is advised or left to the operator.

**Verdicts**

- Adopt: snapshot export and apply (ADR 0003, not built). It is the main gap this survey confirms. The snapshot should carry roles and endpoints too, so that no separate sync tool is needed; that goes beyond ADR 0003, which names the content schema only, and needs the owner's decision.
- Adopt: the production schema lock (ADR 0003 item 4), which matches Strapi's read-only builder.
- Adopt: refuse a snapshot from another version, with no silent override.
- Keep the advisory lock on system migrations: it covers the race in directus#23707.
- Do differently: before a release with a migration, say how to back up and try a restore. `docs/operations.md:28` records that off-machine backup and a large restore are untried.

## 5. What users complain about most

| Theme                                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                        | Lesson (inference)                                  |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Data lost or altered by schema changes | Strapi [#25481](https://github.com/strapi/strapi/issues/25481) (open, values vanish after a schema edit), [#20513](https://github.com/strapi/strapi/issues/20513) (tables pruned; closed as not planned)                                                                                                                                                                                                        | Confirmation and a count of losses matter           |
| Schema transfer between environments   | Directus [#25760](https://github.com/directus/directus/issues/25760) (apply tries to create tables that migrations already made, open), [#20428](https://github.com/directus/directus/issues/20428) (type changes in transit, open), [#23379](https://github.com/directus/directus/issues/23379) (default 0 became null, closed); Hasura [#8819](https://github.com/hasura/graphql-engine/issues/8819) (closed) | Test a round trip for every column type and default |
| Developer-mode sync breaks             | Payload [#11969](https://github.com/payloadcms/payload/issues/11969) (push errors with SQLite, open)                                                                                                                                                                                                                                                                                                            | Do not add a second, implicit way to change tables  |
| Migrations on upgrade or in clusters   | Directus [#22120](https://github.com/directus/directus/issues/22120), [#23707](https://github.com/directus/directus/issues/23707); Payload [#8757](https://github.com/payloadcms/payload/issues/8757); Strapi [#22725](https://github.com/strapi/strapi/issues/22725) (slow permission checks after v5)                                                                                                         | Upgrade a filled database in CI, not an empty one   |
| Missing features, by reactions         | Strapi multi-tenancy [#1465](https://github.com/strapi/strapi/issues/1465), ordering entries [#3946](https://github.com/strapi/strapi/issues/3946); Directus conditional fields [#3151](https://github.com/directus/directus/issues/3151); Hasura computed-field filters [#3772](https://github.com/hasura/graphql-engine/issues/3772)                                                                          | Input for the phase order in 0003, not a plan       |

Issue states are as of the view date; a closed issue is not proof of a fix.

## Proposed order

1. Snapshot export and apply, with round-trip tests per column type (section 4, 5).
2. Production schema lock and drift report (sections 1, 4).
3. Close the two risks of [0010](0010-internal-full-access.md); small.
4. Accept or reject ADR 0022 (section 3e).
5. Later, each with its own ADR: concurrent index step, transactional outbox for webhooks, role presets.

## Open points

- The rule against reading competitor source stays unless the owner changes it. It blocks: Directus apply atomicity, Directus and Hasura multi-instance invalidation, Strapi's schema comparison.
- Should snapshots carry roles and endpoints (section 4)?
- Nothing was installed or run, so no behaviour above is confirmed by test.
