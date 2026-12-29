# Kernel and core driven by models

- Status: Approved by the owner on 2026-12-29, question 1 as proposed. K1 is built.
- Date: 2026-12-29
- Decision record: [ADR 0015](../adr/0015-kernel.md)

## 1. Requirement

The owner's words (2026-12-29):

> "Ta đang thiết kế phần kernel và core cho dự án. Các model phải chạy tuần tự, model như là sự mô tả cho dự án. [...] Chúng ta sẽ dùng oop và dynamic proggram để lập trình động"

and, about these two ideas, "Hãy làm dự án như vậy" (build the project like that):

| Source     | Idea                                                                                                    | Made from the description                                        |
| ---------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Strapi]   | A model describes a content type and is loaded at start; the life cycle is register, bootstrap, destroy | REST and GraphQL APIs, tables, validation, private fields, hooks |
| [Directus] | The descriptions are records in system tables of the database itself                                    | API, interface, permissions, change history                      |

Only public documentation was read.

Reading of the request, to be confirmed by approving this design: models load one after another at start, a request passes through them in a fixed order, and "dynamic programming" means behaviour made from descriptions at run time.

## 2. Model: what describes the project

| Order | Model      | Stored in                                | Needs       | State    |
| ----- | ---------- | ---------------------------------------- | ----------- | -------- |
| 1     | Table      | `sys_tables`                             | -           | Exists   |
| 2     | Field      | `sys_fields`, `sys_field_options`        | Table       | Exists   |
| 3     | Relation   | `sys_relations`, `sys_links`             | Field       | Exists   |
| 4     | Rule       | `sys_indexes`, `sys_checks`              | Field       | Exists   |
| 5     | Role       | `sys_roles`, `sys_users.role_id`         | -           | Exists   |
| 6     | Permission | `sys_permissions` and its fields         | Table, Role | Exists   |
| 7     | Endpoint   | [design 0005](0005-dynamic-endpoints.md) | Table, Role | Proposed |
| 8     | Revision   | not designed                             | Table       | Missing  |

`bootstrap.json` describes the system tables, as a Strapi `schema.json` describes a content type. Records in the database describe everything, as in Directus. The database is the authority (ADR 0003).

A description says **what** exists. **How** something behaves is code in the repository or an installed extension. The database never holds code.

## 3. Kernel

### Life cycle

```mermaid
flowchart LR
  A[register] --> B[bootstrap] --> C[ready] --> D[destroy]
```

| Phase       | Does, in order                                                                                                                   | Fails when                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `register`  | Each module adds its services, model classes and hooks. No database                                                              | A name is added twice                                  |
| `bootstrap` | Connect; check the system tables are current; load the system models in the order of section 2; check each against what it needs | A migration is missing; a model names something absent |
| `ready`     | The API listens                                                                                                                  | -                                                      |
| `destroy`   | The modules stop in the reverse order; the adapter closes                                                                        | -                                                      |

The kernel migrates the system tables only with `AUTO_MIGRATE=true` ([ADR 0016](../adr/0016-migrate-at-start.md)). Today the API listens even while the database is away; with `bootstrap` it would not start. This is a change of behaviour: question 1.

### When a model is loaded

System models load at start. Tables of the developer load on first use and are checked against their version, as the definition cache does today. So a change applies without a restart, and a database with many tables does not slow the start. Strapi loads everything at start; doing that here would need a reload in every instance after each change.

## 4. Contract in the core

```ts
interface Module {
  readonly name: string;
  readonly needs: readonly string[];
  register(registry: Registry): void;
  bootstrap?(): Promise<void>;
  destroy?(): Promise<void>;
}

class Kernel {
  use(module: Module): this; // before start
  start(): Promise<void>; // register all, then bootstrap in the order of `needs`
  stop(): Promise<void>; // reverse order
}

class ModelService {
  // One class for every table; the model says what it does.
  list(caller, query);
  get(caller, id);
  create(caller, records);
  update(caller, target, values);
  delete(caller, target);
}

class UsersModel extends ModelService {} // only what differs: password, sessions

registry.model('sys_users', UsersModel);
registry.hooks('order', { beforeCreate, afterUpdate });
registry.models.for('order'); // the registered class, or ModelService
```

- `ModelService` is today's `RecordService` bound to one table. Permissions stay where they are (ADR 0011).
- A subclass may add rules and may not skip the access check.
- `needs` with a cycle or an unknown name stops the start and names it.
- `awilix` stays inside `apps/api`; the kernel does not depend on it.

## 5. One request

Each step runs after the one before it, and a refusal ends the request.

| #   | Step                    | Refused with     | Today                                 |
| --- | ----------------------- | ---------------- | ------------------------------------- |
| 1   | Who is calling          | 401              | Exists                                |
| 2   | Which model             | 404              | Exists                                |
| 3   | May they                | 403              | Exists                                |
| 4   | Is the input valid      | 400              | Exists                                |
| 5   | `before` hooks          | the hook's error | One global hook, nothing registers it |
| 6   | Read or write           | 400, 409, 503    | Exists                                |
| 7   | `after` hooks           | undoes a write   | Same as 5                             |
| 8   | Leave out hidden fields | -                | Exists                                |

Hooks of a table run in the order they were registered, writes only, inside the transaction. A value a `before` hook returns is validated again.

## 6. Features

| Feature                         | State today                              | Step |
| ------------------------------- | ---------------------------------------- | ---- |
| Tables made from descriptions   | Works                                    | -    |
| REST                            | Works, `/data/:table`                    | -    |
| Validation                      | Types, length, required; no `min`, `max` | K3   |
| Private fields                  | `hidden`                                 | -    |
| Permissions                     | Table, row, field                        | -    |
| Hooks                           | Interface only                           | K3   |
| Endpoints with their own access | Designed (0005)                          | K4   |
| Change history of records       | Missing; needs its own ADR               | K5   |
| GraphQL                         | Missing; needs a new package             | K6   |
| Interface                       | Missing; needs its own plan              | K7   |

## 7. Order of work

| Step  | Content                                               | Migration           | Done when                                       |
| ----- | ----------------------------------------------------- | ------------------- | ----------------------------------------------- |
| K1    | `Kernel`, `Module`, life cycle; `services.ts` uses it | None                | All tests pass unchanged; start order is tested |
| K2    | `Registry`, `ModelService`, `UsersModel`              | None                | All tests pass unchanged                        |
| K3    | Hooks per table, `min` and `max`                      | None                | A hook can refuse and can change a write        |
| K4    | Endpoints                                             | `004`               | Design 0005                                     |
| K5-K7 | History, GraphQL, interface                           | Each designed first | -                                               |

## 8. Constraints

No SQL in the core; the kernel reaches the database through the adapter and reads its declared capabilities; no change of content tables at start; destructive changes keep their preview. K1 to K3 change no system table. How an installed extension is found and loaded is not designed here.

## 9. Rejected

| Alternative                        | Why not                                                    |
| ---------------------------------- | ---------------------------------------------------------- |
| Code stored in the database        | Its author gets the whole server                           |
| Models as files only, as in Strapi | Changing them needs a restart; ADR 0003 chose the database |
| A class generated for every table  | Nothing differs between them; one class reads the model    |
| Load every table at start          | See section 3                                              |

## 10. Test ideas

- Modules bootstrap in the order of `needs` and destroy in reverse; a cycle or a missing name stops the start.
- A failing `bootstrap` destroys the modules already started.
- A table created at run time has a `ModelService` at once.
- Hooks run in order; a refusing hook leaves no record; a hook cannot widen access.
- Missing migration: the start fails and names it.

## 11. Questions for the owner

| #   | Question                                                | Proposal                                          |
| --- | ------------------------------------------------------- | ------------------------------------------------- |
| 1   | May the API refuse to start while the database is away? | Yes: fail at start, let the process manager retry |

[Strapi]: https://docs.strapi.io/cms/backend-customization/models
[Directus]: https://directus.com/docs/guides/data-model/collections
