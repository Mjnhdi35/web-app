# 0010. Internal calls that run with full access

- Date: 2027-01-01, code at `2cb840e`. Read only; nothing was run against a server and no test was run.
- Question: which internal calls run without a permission limit, can a request of a user reach them, and is a check made first?

## Words

There are two ways past the permission check:

1. **An access that grants everything**: `everything` (`security/access.ts:21`) or the caller `administrator` (`access.ts:30`).
2. **A direct adapter call** (`readSchema`, `readRecords`, `writeRecords`, `changeSchema`, `loadTable`, `tableVersion`). The adapter knows no caller, so any check is the service's.

Paths below are under `packages/core/src` unless they start with `apps/`.

**Safe** = a check precedes the call on every path found. **Risk** = correct today only because of a condition that nothing enforces, or a check is weaker than it looks. **Uncertain** = needs a test or a decision.

## 1. Where full access is given

| Place                                       | What                                                                               | Reached by a request?           | Check before                                                                                                                                                        | Class                                                                                                                                                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security/access-check.ts:47`               | Returns `everything`                                                               | Yes                             | Caller is the environment token, or `administrator: true`, which only a session of an administrator role gets (`services/auth.ts:119-124`)                          | Safe                                                                                                                                                                                                            |
| `apps/api/src/http/auth.ts:20`              | Makes the caller `administrator`                                                   | Yes                             | Constant-time comparison with `ADMIN_TOKEN`                                                                                                                         | Safe                                                                                                                                                                                                            |
| `apps/api/src/routes/auth.ts:14`            | `callerOf`: **no principal means administrator**                                   | Yes, every route that uses it   | `requireToken` must have run first (`apps/api/src/http/app.ts:55`). Nothing in the function or its type says so                                                     | **Risk**: a route mounted before the token would treat a stranger as administrator                                                                                                                              |
| `services/endpoint.ts:382`                  | `actor = caller ?? administrator`: **a stranger becomes the administrator caller** | Yes, public endpoints, no token | The model is given the endpoint's own access (`:367-379`), which ignores the caller and allows one action on one table. `userOf` gives null (`records/model.ts:12`) | **Risk**: safe with `ModelService`; a registered model class that calls `requireAdministrator(caller)` or trusts the caller would let a stranger through. None is registered today (`kernel/registry.ts:35-40`) |
| `apps/api/src/commands/benchmark.ts:30-137` | Passes `administrator`                                                             | No, a command                   | Whoever runs it holds the database URL                                                                                                                              | Safe                                                                                                                                                                                                            |

No function defaults to full access. `access` is a required argument of `find`, `create`, `update` and `delete` (`records/query.ts:24`, `records/write.ts:49-59`), and `everything` appears only in the two files above. `packages/core/CLAUDE.md` says `queries` and `writer` default it to `everything`: **out of date**.

## 2. Direct adapter calls reachable from a request

### Behind `requireAdministrator` (all safe)

`requireAdministrator` is the first statement of each method; `onlyAdministrator` (`apps/api/src/routes/auth.ts:45-50`) is a second layer for every path outside `/data/`.

| Method                                                    | Check                                          | Adapter calls                        |
| --------------------------------------------------------- | ---------------------------------------------- | ------------------------------------ |
| `UsersModel.createUser`                                   | `services/user.ts:63`                          | `:68`                                |
| `UsersModel.updateUser`                                   | `:81`                                          | `:95`                                |
| `UsersModel.issueToken`                                   | `:110`                                         | `:113`, `:119`                       |
| `UsersModel.revokeToken`                                  | `:132`                                         | `:134`                               |
| `RoleService.createRole`, `deleteRole`                    | `services/role.ts:81`, `:99`                   | `:88`, `:101`                        |
| `RoleService.grant`, `revokeGrant`                        | `:115`, `:156`                                 | `:136`, `:160`, `:202`               |
| `RoleService.assignRole`, `removeUserRole`                | `:169`, `:183`                                 | `:174`, `:188`, `:202`               |
| `EndpointService.create`, `delete`                        | `services/endpoint.ts:157`, `:178`             | `:162`, `:167`, `:180`               |
| `EndpointService.setMethod`, `removeMethod`               | `:188`, `:260`                                 | `:204-255`, `:262-268`               |
| `DefinitionService.listTables`, `getTable`                | `services/definition.ts:33`, `:45`             | `:34`, `:38`, `:46`, `:58`           |
| `ChangeService.plan`, `apply`, `listChanges`, `getChange` | `services/change.ts:48`, `:58`, `:115`, `:121` | `:50`, `:65`, `:101`, `:116`, `:124` |

### Open to non-administrators or strangers

| Call                                                                      | Who reaches it                | Check                                                                                                  | Class                                                                                              |
| ------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `AuthService.signIn` (`services/auth.ts:79-102`, writes at `:90`, `:198`) | Anyone                        | None by design. Writes the failure counter and a session only after the password matches               | **Risk**: 10 wrong passwords lock any known address for 15 minutes (`:35-36`); no limit per sender |
| `AuthService.authenticate` (`:107-126`)                                   | Anyone with a header          | It is the check                                                                                        | Safe                                                                                               |
| `AuthService.signOut` (`:143`)                                            | Signed in                     | Deletes only the session id of the principal                                                           | Safe                                                                                               |
| `AuthService.me` (`:146-160`)                                             | Signed in                     | Reads only the principal's own row                                                                     | Safe                                                                                               |
| `EndpointService.resolve` (`services/endpoint.ts:282-294`)                | Anyone                        | `allows` (`:291`) before the table is read; a stranger gets one answer for "missing" and "not allowed" | Safe. A signed-in user can tell 404 from 403, so learns which endpoints exist                      |
| `EndpointService.published` (`:306-340`, `/openapi.json`)                 | Anyone                        | `allows` per method (`:319`) before it is listed                                                       | Safe                                                                                               |
| `EndpointService.#call` (`:344-345`)                                      | After `allows`                | As above                                                                                               | Safe                                                                                               |
| `records/query.ts:326`                                                    | Signed in, `/data`            | `access(…, 'read')` for the table and every related or junction table (`readable`, `:101-108`)         | Safe                                                                                               |
| `records/write.ts:407`, `:436`, `:458`                                    | Signed in, `/data` and `/api` | `access` before each; nested creates ask per table; system tables refused (`:200`)                     | Safe, see below                                                                                    |
| `security/access-check.ts:32`, `:34`, `:66`                               | Part of the check             | -                                                                                                      | Safe                                                                                               |

### Not reachable from a request

`kernel/modules.ts:22`, `:28`, `:31` (start and stop), `apps/api/src/commands/migrate.ts:6`, `:9` (command). `schema/cache.ts:50`, `:54`, `schema/system-records.ts:13`, `:50` and `security/identity.ts:53` are helpers of the rows above.

The web app holds no administrator token: it forwards the session of the user (`apps/web/lib/forward.ts:36-48`), and the public pages read one public endpoint with no token (`apps/web/lib/site-content.ts`).

## 3. Open points

| #   | Point                                                                                                                                                                                                         | Class                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| O1  | A nested create sets the parent column even when the caller's field list leaves it out. Through an endpoint only a relation of a table to itself can be nested; one `post` may then create up to 1000 records | **Uncertain**: read from `records/write.ts:225-285`; needs a test and a decision |
| O2  | A missing table answers 404 before access is asked (`records/query.ts:103-106`, `write.ts:201-204`), so any signed-in user can probe table names                                                              | Risk, low                                                                        |
| O3  | Grants are read outside the transaction of the write, so a permission removed during a request still applies to it                                                                                            | Risk, low                                                                        |

## Proposals

1. `callerOf` fails closed: the token middleware stores the administrator too, and a missing caller throws.
2. The endpoint passes an explicit anonymous caller, not `administrator`.
3. Correct `packages/core/CLAUDE.md`.
4. A test for O1, and one that calls every administrator route with a user token.

## Not checked

No request was sent and no test run. Hooks and model classes of an installation are out of view. SQL injection, session handling and password storage were not part of the question.
