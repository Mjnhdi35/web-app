# 0014: How the application is modelled: objects, metadata, services, back end and front end

Status: Proposed, nothing is approved. It describes the code of pull request 42 as read, not as run.

## 1. Requirement

The owner, 2026-12-31: "Tiếp tục refactor monorepo này. Chúng ta tiếp tục đưa ra phương án xem liệu 1 application cần model ra sao object có hành vi như nào? Liệu metadata sẽ ứng dụng ra sao. Có các service nào và chúng hoạt động ra sao. Ứng dụng của be và fe khi làm web app là gì? Ứng dụng của strapi, directus để làm gì."

In English: keep refactoring; say how an application is modelled and how its objects behave, how metadata is used, which services there are and how they work, what the back end and front end of a web app are for, and what Strapi and Directus are for.

## 2. An application in general

| Layer     | Answers                            | Here                              |
| --------- | ---------------------------------- | --------------------------------- |
| Model     | What exists and which rules hold   | definitions, `validation`, `core` |
| Behaviour | What may happen to it, and by whom | services, access, hooks           |
| Storage   | How it is kept                     | `adapter-postgres`                |
| Contract  | How others ask                     | `apps/api`, `sdk`                 |
| Interface | How a person sees and does it      | `apps/web`, `ui`                  |

An object needs behaviour of its own only when it has rules that data cannot express: states it moves between, or steps that must happen together. Otherwise it is data, and one general behaviour serves every kind of it.

This project is a generic engine: the developer's `post` or `order` is not known when the code is written. So their records are data, and behaviour belongs to the engine.

## 3. Objects and their behaviour

| Object                 | Kept in                                                   | States                   | Behaviour                                                                |
| ---------------------- | --------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------ |
| Table definition       | `sys_tables`, `sys_fields`, `sys_field_options`           | version                  | Immutable value built by `buildTable`; changes only through a plan       |
| Relation, index, check | `sys_relations`, `sys_links`, `sys_indexes`, `sys_checks` | -                        | Part of a definition                                                     |
| Plan and change        | `sys_changes`, `sys_change_steps`                         | applied, failed          | Planned, confirmed when data is lost, applied under a lock               |
| Record                 | the developer's own table                                 | none                     | A plain row: validated, access-checked, passed through hooks             |
| User                   | `sys_users`                                               | active, disabled, locked | Signs in; locked for 15 minutes after 10 failures; developers add fields |
| Session, token         | `sys_sessions`, `sys_tokens`                              | valid, expired, revoked  | Turns a secret into a caller; only a digest is stored                    |
| Role, permission       | `sys_roles`, `sys_permissions`                            | -                        | Per table and action: a row filter and a field list                      |
| Endpoint               | `sys_endpoints` and its three tables                      | -                        | Per method: public or roles; the method is the whole grant               |

Records have no class, on purpose. A table that has rules of its own gets a model class (`UsersModel`) or hooks.

Limits that shape behaviour: a page holds 100 records by default and 1 000 at most, relations are included to depth 3, at most 1 000 related records, and one write holds at most 1 000 records.

Errors: `ValidationError` (field paths, never values), `SchemaError` (`invalid`, `forbidden`, `not_found`, `conflict`), `AdapterError` (neutral database kinds, no driver text).

## 4. Metadata

Metadata is the model written as records. The database is its authority (ADR 0003).

| Uses it                     | What it gets                                                  | State                     |
| --------------------------- | ------------------------------------------------------------- | ------------------------- |
| Schema change               | Real tables, columns, constraints                             | built                     |
| Validation                  | Type, length, bounds, format, choices                         | built                     |
| Query and write             | Which names exist, relations, hidden fields, automatic values | built                     |
| Access                      | Which rows and fields a role reaches                          | built                     |
| Endpoints, OpenAPI          | Routes and their description without a restart                | built                     |
| Forms and lists             | Label, widget, choices                                        | built, editing is partial |
| Files, publishing, webhooks | Field type for a file, draft state, what to send on a change  | not built                 |

```text
administrator -> plan -> confirm -> apply (lock, version check) -> new version
request -> definition from cache (version asked at most every 2 s) -> check -> query
```

What metadata should describe: shape, rules of one value, who may reach what, how it is shown. What it should not: conditions across records, money, side effects. Those are code (hooks, services). A rule language in the database would be a second programming language with no types and no tests.

Weak point, counted from the code and not measured: only table definitions are cached. Grants are read again on each request, up to five reads for a role. ADR 0022 and [design 0011](0011-flows-and-structures.md) answer it with one snapshot per revision.

## 5. Services

All are built once in `apps/api/src/services.ts` with `awilix`, and take the caller as an argument.

| Service             | Does                                          | Refuses                              |
| ------------------- | --------------------------------------------- | ------------------------------------ |
| `AuthService`       | Sign in and out, token to caller, own record  | Gives no reason for a failed sign-in |
| `DefinitionService` | Reads tables                                  | Non-administrators                   |
| `ChangeService`     | Plans, applies and lists schema changes       | Stale plan, unconfirmed data loss    |
| `RecordService`     | Records of any table, through its model class | Ungranted action, field or row       |
| `UsersModel`        | Users and machine tokens                      | Non-administrators for management    |
| `RoleService`       | Roles, grants, assignment                     | A filter the columns cannot hold     |
| `EndpointService`   | Defines endpoints and resolves a call to one  | Public `patch` or `delete`           |

The `Kernel` starts modules in order of `needs`: `database` (refuses a database that lags unless `AUTO_MIGRATE=true`), then `models`. A module of an installation adds model classes and hooks.

```text
read:   HTTP -> who is calling -> service -> grant -> definition -> check query -> select
write:  HTTP -> who -> grant -> check values -> [transaction: before hook, write, after hook, row filter]
public: HTTP -> endpoint and method -> may this caller? -> the method's grant -> same read or write
```

## 6. Back end and front end

| Concern      | Back end (`apps/api`, `core`) | Front end (`apps/web`)                                                  |
| ------------ | ----------------------------- | ----------------------------------------------------------------------- |
| Rules        | Decides                       | Repeats some to answer sooner, via `validation`                         |
| Access       | Decides                       | Hides what cannot be done; protects nothing                             |
| Secrets      | Stores digests                | Server side holds the session cookie; the browser never reads the token |
| Data         | Owns it                       | Reads through `sdk` only                                                |
| Presentation | None                          | All of it                                                               |

`apps/web` has two faces:

- Admin: browser -> Next server (`/api/*`, allow-list, own origin, 1 MB, 30 s) -> API with the session token.
- Public site `/site`: Next server -> one public endpoint without a token, cached for about a minute.

## 7. What Strapi and Directus are for

From [research 0003](../research/0003-headless-cms.md) (public documentation, read 2026-12-29).

Both give a team a back end and an admin screen without writing them for each project: define content, edit it, and serve it through an API to a site or an app. Directus presents itself as a back end over a database; Strapi as a CMS with a content type builder.

| Use one for                            | Write your own for                             |
| -------------------------------------- | ---------------------------------------------- |
| Websites, blogs, catalogues, marketing | Ledgers, booking, stock under contention       |
| The back office of a small application | Rules that span many records                   |
| One content source for web and mobile  | Latency or data shapes a generic engine misses |

What this project takes from the category is the idea of modelling at run time with an API and screens that follow. It lacks files, draft and publish, and webhooks (plan 0014, M5 to M7). Nothing of either product is copied, and Directus code is not opened.

## 8. Options

| Option | What it is                                                                                                                                                                        | Verdict                                                                       |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A      | Keep the generic engine. Behaviour enters at three places: field metadata (data), hooks and model classes (code), a service for a use case that spans records, such as publishing | Recommended                                                                   |
| B      | Code first: a class or schema file per content type                                                                                                                               | Rejected: it drops run-time modelling and contradicts ADR 0003                |
| C      | Entity and repository classes for every table, developers' included                                                                                                               | Rejected: their tables are unknown to the code, so the classes would be empty |
| D      | A rule language in metadata                                                                                                                                                       | Rejected: see section 4                                                       |

Under A, the refactor continues as [plan 0015](../plans/0015-optimise-and-restructure.md) orders it:

1. Merge pull requests 41 and 42.
2. Wave 2: pool limit and timeouts first (they stop a slow database from holding the API), system tables as code (ADR 0024), then the metadata snapshot (ADR 0022).
3. Wave 3: API modules (ADR 0025).
4. Then product milestones M5 to M8. A rate limit on sign-in and public endpoints should not wait for M8 if the API faces the internet.

Redis (wave 5) has no measured need yet.

Migration: A itself needs none. ADR 0022 brings two forward-only migrations, described there.

## 9. Test ideas

- A warm read asks the database a fixed number of questions, whatever the number of tables.
- A withdrawn grant is refused on the next request.
- A module hook that throws leaves no record behind (exists).
- A database that does not answer gives 503 within the timeout.
