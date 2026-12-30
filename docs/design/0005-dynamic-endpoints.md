# Endpoints defined at run time

- Status: Built. ADR 0014 was accepted on 2026-12-29. Two points differ from the text below: the migration is `008`, and only `get` and `post` can be public.
- Date: 2026-12-29
- Decision record: [ADR 0014](../adr/0014-dynamic-endpoints.md)

## 1. Requirement

The owner's words (2026-12-29):

> "api cho phép tạo động, nghĩa là ta sẽ mô tả các method get post ... như là enum trong db. Khi ở giao diện họ có thể tạo api với nhiều loại method, có thể gán quyền cho người khác gọi như public hoặc có quyền mới được gọi"

In English: APIs are created at run time; HTTP methods are described like an enum in the database; a user interface creates an API with several methods and lets others call it either publicly or only with a permission.

An **endpoint** is a named address over one table. Each of its methods says who may call it and which records and fields it reaches. It holds data only, never code.

What exists today and stays: every table has `/data/:table` at once, governed by role permissions on the table (ADR 0011).

## 2. Model

| Table                  | Columns besides `id`                           | Unique                             |
| ---------------------- | ---------------------------------------------- | ---------------------------------- |
| `sys_endpoints`        | `name`, `table_id`, `description`              | `name`                             |
| `sys_endpoint_methods` | `endpoint_id`, `method`, `is_public`, `filter` | (`endpoint_id`, `method`)          |
| `sys_endpoint_fields`  | `endpoint_method_id`, `field_id`               | (`endpoint_method_id`, `field_id`) |
| `sys_endpoint_roles`   | `endpoint_method_id`, `role_id`                | (`endpoint_method_id`, `role_id`)  |

- `method` is `get`, `post`, `patch` or `delete`, kept by a check constraint as `sys_permissions.action` is. A database enum type is not used: only some databases have one.
- `name` matches `^[a-z][a-z0-9_-]{0,62}$`.
- Deleting an endpoint, its table, a field or a role deletes the records that point to it.
- `table_id` may not be a system table, `sys_users` included.
- Fields are always listed. There is no "all fields", so a field added to the table later is never exposed by itself.
- Ids are stored, so renaming a table does not change the address. Renaming a field does change the keys a client sees.

## 3. Rules

| Rule                                                                                  | Reason                                        |
| ------------------------------------------------------------------------------------- | --------------------------------------------- |
| A method that is not public and lists no role is for the administrator only           | Refused by default                            |
| Calling an endpoint needs no permission on the table; the endpoint is the whole grant | One place says what is exposed                |
| A public method lists no roles                                                        | One meaning                                   |
| A public method's filter may not use `$user`                                          | There is no caller                            |
| `get`, `post`, `patch` need at least one field; `delete` takes none                   | A delete reads and writes no field            |
| A `post` must list every field that is required and has no default                    | Otherwise it can never create a record        |
| Records outside the filter are answered as if missing                                 | ADR 0011                                      |
| A `post` or `patch` result must match the filter, or the write is undone              | ADR 0011                                      |
| No `include`, no filters on related records, no nested writes                         | They would reach a table the endpoint did not |

## 4. Contract in the core

A new `EndpointService`:

| Method                                                                         | Caller        |
| ------------------------------------------------------------------------------ | ------------- |
| `create(caller, input)`                                                        | administrator |
| `delete(caller, name)`                                                         | administrator |
| `setMethod(caller, name, method, input)`, `removeMethod(caller, name, method)` | administrator |
| `resolve(name, method, caller)`                                                | anyone        |

`caller` for `resolve` is the administrator, a user, or nobody. It answers the table name and an `Access` (`security/access.ts`) that grants one action on that table with the method's filter and fields, and refuses every other table and action. Records are then read and written by the code that enforces ADR 0011 today, so there is no second enforcement path.

| Method   | Action   |
| -------- | -------- |
| `get`    | `read`   |
| `post`   | `create` |
| `patch`  | `update` |
| `delete` | `delete` |

No new adapter operation: definitions are read with `readSchema` and written with `writeRecords`, as roles are. They are read on every request and not cached, so a removed permission applies to the next call and nothing has to be reloaded.

The planner refuses to delete or retype a field that an endpoint filter uses, as it does for a permission filter.

## 5. API

### Defining (administrator only)

| Call                                      | Body                                   | Answer       |
| ----------------------------------------- | -------------------------------------- | ------------ |
| `POST /endpoints`                         | `{ name, table, description? }`        | 201 `{ id }` |
| `DELETE /endpoints/:name`                 | -                                      | 200          |
| `PUT /endpoints/:name/methods/:method`    | `{ public, roles?, fields?, filter? }` | 200          |
| `DELETE /endpoints/:name/methods/:method` | -                                      | 200          |

`PUT` replaces the method whole, its roles included, in one transaction. Lists are read through `/data/sys_*`.

### Calling

| Call                    | Body       | Answer                                           |
| ----------------------- | ---------- | ------------------------------------------------ |
| `GET /api/:name`        | -          | 200 `{ data: [...] }`, `limit` and `offset` only |
| `GET /api/:name/:id`    | -          | 200 the record                                   |
| `POST /api/:name`       | one record | 201 `{ id }`                                     |
| `PATCH /api/:name/:id`  | new values | 200 `{ id }`                                     |
| `DELETE /api/:name/:id` | -          | 200 `{ id }`                                     |

A write answers the id only, so it never shows a field that `get` would not.

### One call

1. No `Authorization` header means nobody. A header that is not a valid token answers 401, also on a public method.
2. Find the endpoint and method.
3. Decide: public lets anyone through; otherwise the administrator, or a user whose role is listed.
4. Only now read the body, so a stranger's body is read for public methods alone.
5. Run through the record code with the access of step 3.

`/api` is mounted before the token wall of `createApp`; every other path stays behind it.

### Errors

| Case                                                                             | Status          |
| -------------------------------------------------------------------------------- | --------------- |
| Nobody, and the method is not public or does not exist                           | 401             |
| A token, and no such endpoint or method                                          | 404             |
| A user whose role is not listed                                                  | 403             |
| No record with that id within the filter                                         | 404             |
| A field not listed, or an invalid value                                          | 400             |
| Definition: taken name, system table, unknown field or role, a rule of section 3 | 400, 404 or 409 |

A stranger gets 401 for a missing endpoint too, so names cannot be probed.

### Limits

Page size and filter conditions as in requirement N2; body 1 MiB as today.

## 6. Constraints

| Constraint                  | How                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| No SQL in the core          | Records and filter trees only                                                                  |
| Declared capabilities       | Saving a method needs `transactions`, as saving a permission does                              |
| No schema change at startup | New tables come from migration `004`, run by command                                           |
| Destructive changes         | Deleting an endpoint loses its definition, no record of a user table. No preview, as for roles |

Migration: a new file `004-endpoints.json`, added with `addSystemTables`, plus its `bootstrap.json` records. Nothing existing is rewritten, and an existing database only needs `db:migrate`.

## 7. Risks of public access

| Risk                                                                                 | In this design                    |
| ------------------------------------------------------------------------------------ | --------------------------------- |
| There is no rate limit, so a stranger can flood reads or fill a table through `post` | Open, see question 1              |
| A public `patch` or `delete` lets anyone change the records the filter reaches       | Allowed, as asked; see question 2 |
| A unique error tells a stranger that a value exists                                  | Accepted, as in ADR 0011          |
| A `delete` rule `cascade` removes related records without asking                     | Accepted, as in ADR 0011          |

## 8. Rejected

| Alternative                                         | Why not                                                                       |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| Stored code or SQL in an endpoint                   | Its author gets the whole server                                              |
| Permission taken from the role's grant on the table | A public call has no role; the endpoint's fields would not be the whole truth |
| An anonymous role in `sys_roles`                    | It would open `/data` too                                                     |
| Methods as a list in one column                     | Not third normal form; each method has its own access                         |
| Registering an Express route per endpoint           | Needs reloading in every instance; one generic route does not                 |
| `put`                                               | The records API has no replace operation                                      |

## 9. Test ideas

- A new method is refused to nobody and to a user until public or granted.
- A public `get` returns only listed fields and filtered records; a new column does not appear.
- A role not listed gets 403; removing a role applies to the next call.
- `$user` in a filter limits a user to their own records, and is refused on a public method.
- `post` outside the filter saves nothing; an unlisted field is refused.
- Nested records, `include` and unknown query parameters are refused.
- A wrong token on a public method gets 401.
- A stranger's body to a non-public method is not read.
- Renaming the table keeps the address; deleting a field used by a filter is refused.
- Migration `004` works on a database that already has user tables.

## 10. Out of this design

Custom filters and sorting by the caller, relations in answers, endpoints over several tables, endpoints written in extension files (plan 0007), OpenAPI, CORS, rate limits.

## 11. Questions for the owner

| #   | Question                                                                      | Proposal                                      |
| --- | ----------------------------------------------------------------------------- | --------------------------------------------- |
| 1   | Is a request limit needed before public methods ship?                         | Yes before a release, not before the code     |
| 2   | May `patch` and `delete` be public?                                           | As written: yes. Safer: `get` and `post` only |
| 3   | Is the endpoint the whole grant, with no table permission needed (section 3)? | Yes                                           |
