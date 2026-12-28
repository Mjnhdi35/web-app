# Project architecture and services

- Status: Approved by the owner on 2026-12-27.
- Date: 2026-12-27

The owner asked for: a folder tree and services designed ahead, following the use cases in [0002](0002-use-cases-and-model.md).

## 1. Layers

A plain layered design. No hexagonal architecture, CQRS or microservices: the owner ruled them out as more than is needed. One server process, three packages.

| Layer       | Where                       | Responsibility                          | May import                |
| ----------- | --------------------------- | --------------------------------------- | ------------------------- |
| HTTP        | `apps/api`                  | Read the request, shape the answer      | services                  |
| Services    | `core/src/services`         | One use case group each, and rules      | logic, database interface |
| Logic       | other folders of `core/src` | Definitions, changes, records, security | database interface        |
| Data access | `adapter-postgres`          | Knex and SQL                            | database interface        |

The database interface (`core/src/database`) is what services and logic call and the adapter implements. It exists today (ADR 0005). Imports go down this table only. `services.ts` in the API is the one place that creates the adapter and passes it to the services.

## 2. Folder tree

Tests stay next to the code.

```text
apps/api/src/
  main.ts                  process entry
  config.ts                the only reader of the environment
  services.ts              creates the adapter and the services
  commands/migrate.ts      UC1
  http/                    app, auth, body, errors, request-log, shutdown, id
  routes/                  auth, users, roles, schema, data

packages/core/src/
  index.ts                 the public exports
  errors.ts
  services/                definition, change, record, auth, user, role
  schema/                  types, build from records, system model, column types, cache
  changes/                 requests, planner, apply
  records/                 filter, query, write, validation, hooks
  security/                access check, passwords, secrets
  database/                the adapter interface

packages/adapter-postgres/
  migrations/              released files, never edited
  src/
    index.ts               the adapter
    errors.ts
    records/               records, where, condition
    schema/                load-table, operations, create-tables
    migrate/               migrate, add-system-tables
    testing/               rolled-back test database
```

A folder for custom endpoints (decided in [plan 0007](../plans/0007-directus-like-roadmap.md)) is added when that work starts.

## ESM and workspace packages

| Rule                                                                                  | Why                                                                    |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Relative imports end in `.ts`; only erasable TypeScript syntax                        | Node runs the source directly; the build rewrites the ending           |
| Another package is imported by its name, through `exports`, never by a path           | The `source` condition and `dist` stay interchangeable                 |
| One process resolves either all source or all `dist`                                  | A package loaded twice gives two error classes, and `instanceof` fails |
| Only `index.ts` of a package gathers exports, each by name; no index file per folder  | Folder indexes make import cycles easy                                 |
| No import cycles, and no work done by importing a module except reading its own files | Load order stays predictable                                           |
| A dependency is declared in the package that imports it, `workspace:*` for ours       | pnpm does not make an undeclared package available                     |

Moving files breaks paths that the type checker does not see:

| Path                                            | Used by                             |
| ----------------------------------------------- | ----------------------------------- |
| `new URL('../bootstrap.json', import.meta.url)` | `system-model.ts`, `schema.test.ts` |
| `new URL('../migrations/...', import.meta.url)` | `migrate.ts`                        |
| `exports` entry `./testing`                     | `adapter-postgres/package.json`     |
| `src/migrate-command.ts` and `src/main.ts`      | scripts in `apps/api/package.json`  |

Each move is checked against the built program, not only the source: build, smoke, and one run of `db:migrate` and `start`.

## 3. Services

Every method that reads or writes data takes the caller as a required argument: the administrator, or a user id.

| Service             | Methods                                                                            | Use cases | From today                |
| ------------------- | ---------------------------------------------------------------------------------- | --------- | ------------------------- |
| `DefinitionService` | `listTables`, `getTable`                                                           | UC7       | `catalog.ts`              |
| `ChangeService`     | `plan`, `apply`, `listChanges`, `getChange`                                        | UC3-UC7   | `schema-changes.ts`       |
| `RecordService`     | `list`, `get`, `create`, `update`, `delete`                                        | UC10-UC11 | `queries.ts`, `writes.ts` |
| `AuthService`       | `signIn`, `authenticate`, `signOut`, `me`                                          | UC2       | `auth.ts`                 |
| `UserService`       | `createUser`, `updateUser`, `issueToken`, `revokeToken`                            | UC8       | `auth.ts`                 |
| `RoleService`       | `createRole`, `deleteRole`, `grant`, `revokeGrant`, `assignRole`, `removeUserRole` | UC9       | `roles.ts`                |

UC1 is a command that calls the adapter's `migrate`; it needs no service.

| Rule              | Design                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| Dependencies      | A service receives the adapter and the definition cache. `RecordService` also receives the access check |
| Between services  | No service calls another service's write method                                                         |
| Errors            | `SchemaError` (invalid, forbidden, not_found, conflict), `ValidationError` (per field), `AdapterError`  |
| HTTP              | `http/errors.ts` is the only place that turns an error into a status                                    |
| Limits of a query | Those in the code today (requirement N2)                                                                |

## 4. Fields of your own on `sys_users`

The owner approved developer fields on system tables, starting with `sys_users` only.

| Rule                                                                                                             | Source   |
| ---------------------------------------------------------------------------------------------------------------- | -------- |
| System tables and fields (`is_system`) change only through migrations                                            | Owner    |
| Developer fields on `sys_users` are added, changed and deleted through `ChangeService`                           | Owner    |
| A `hidden` field is never returned, filtered or sorted on                                                        | Proposal |
| A developer field is nullable or has a default, so creating a user cannot break                                  | Proposal |
| The administrator writes these fields through `UserService`; a user reads their own with `me`                    | Proposal |
| A migration that adds a system field with a name a developer already uses stops and reports it, changing nothing | Proposal |

## 5. Order of work

1. Move files into the tree above with no change of behaviour; all tests pass unchanged.
2. Split `auth.ts` into the two services and make the caller a required argument.
3. Change the model to the one in 0002, with its ADR.
4. Add developer fields on `sys_users`.

## 6. Staff review

| Finding                                                                                       | Consequence                                   |
| --------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `access` defaults to `everything` today, so a forgotten argument gives full access            | The caller becomes required (step 2)          |
| Moving files and changing the model together would hide faults in review                      | Step 1 is its own pull request                |
| Step 3 rewrites much of `model/` and `changes/`, so tidying their insides in step 1 is wasted | Step 1 only moves and renames                 |
| Folders per use case would repeat the planner and the cache in several places                 | Services sit together; logic is split by task |
| A repository layer between services and the adapter would only forward calls                  | Not added                                     |

## 7. Test ideas

- Lint refuses an import that goes up the layers, and Knex outside the adapter.
- The built API starts and migrates, not only the source.
- Every `RecordService` method refuses a user without a grant.
- A developer field on `sys_users`: add, set, read through `me`, delete; a required one without default is refused.
- `password_hash` cannot be returned, filtered or sorted on.
