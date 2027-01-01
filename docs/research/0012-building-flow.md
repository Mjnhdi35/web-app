# 0012: How other products lead an admin from a table to data, and what backend and frontend must agree on

Read on 2027-01-01. Public documentation only, through a summarising fetch tool; no product was run and no source was opened. Nothing here is approved.

## Question

The owner, 2027-01-01: "be fe phải phối hợp. Và bạn hãy xem hướng dẫn của các đối thủ khi họ dựng hệ thống" (backend and frontend must work together; look at the competitors' guides for building a system). The flow is the owner's: sidebar, create a table, its columns, relations with other tables, enter data.

It serves [plan 0018](../plans/0018-admin-build-flow.md): what each step needs on both sides.

## 1. What their guides do

| Step        | Strapi ([quick start][sq], [builder][sb])                                 | Directus ([data model guide][dg], [collections][dc], [fields][df])                 | Supabase ([tables][su])                |
| ----------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------- |
| First entry | A form registers the first administrator                                  | An onboarding screen does (_excerpt_)                                              | Not read                               |
| Navigation  | The builder and the content are two areas; each has a side list of types  | The data model is in the settings; content is its own module                       | One table editor                       |
| Table       | Name, then on to the fields                                               | Name, key type and optional system fields; then the page of the collection         | Name and columns in one form           |
| Columns     | Pick a type, then its settings                                            | Pick an input, then the key; one field at a time                                   | Rows in the same form                  |
| Saving      | One save for everything pending; items are marked new, changed or deleted | The guide goes collection, then field by field                                     | One save for the table and its columns |
| Relation    | A kind of field: other type, one of six kinds, a name on each side        | A kind of field: many-to-one names the other collection and what to show of it     | The page shows SQL only                |
| Data        | Another area: list, then a form                                           | Another area: list, then a form; save and stay, save and create new ([editor][de]) | The page shows SQL only                |

Found in all three guides or two of them:

- Both tables exist before the relation between them is made.
- The many-to-many junction is made by the system in Directus ([relations][dr]); Strapi's guide never mentions one.
- What names a related record is chosen with the relation (Directus) and used when entering data.

Where they differ, and the owner's flow decides: Strapi saves everything at the end, Directus step by step. "Sẽ xong và đến tạo cột" (it is done, then on to the columns) is step by step.

Strapi changes types in development only, and its quick start waits for a restart after saving. Here a change applies on the running server.

## 2. How a form sends relations to their backend

| Topic               | Strapi ([relations][sr])                                         | Directus ([relations][dn])                  |
| ------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| Where               | In the same request as the record                                | In the same request as the record           |
| Change some links   | `connect` and `disconnect`                                       | An object with `create`, `update`, `delete` |
| Replace all         | `set`                                                            | A list                                      |
| Junction table      | Not part of the payloads described                               | Visible: entries are junction records       |
| All or nothing      | Not stated on the page                                           | One transaction                             |
| Picking in the form | A list that loads more and searches as one types ([content][sc]) | Not described on the page read              |

## 3. Each step here: backend and frontend

Read from our code. It corrects plan 0018, which says steps 1 to 4 need no API change.

| Step         | Backend has                                                           | Backend lacks                                                                                                                                             | Frontend lacks                                                                            |
| ------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1. Table     | `create_table` with plan and apply                                    | A refusal that names the input: the planner throws a `SchemaError` with a sentence only (`planner.ts`), so a form cannot mark the field                   | Sidebar; going on to the columns                                                          |
| 2. Columns   | `add_column`, several in one change, in one transaction               | The same, with the position of the column in the list                                                                                                     | Several columns at once; settings that fit the chosen type                                |
| 3. Relations | `add_reference`, `add_relation`, `add_many_to_many`                   | One change for a many-to-many: today the caller makes the junction table, two columns and two relations first. One for a one-to-many seen from this table | The whole screen                                                                          |
| 4. Data      | Create and update; nested records of a one-to-many on create; filters | Setting many-to-many links when a record is created or updated: `write.ts` refuses them                                                                   | Picking when the target has over 1000 records: today an id is typed (`use-references.ts`) |

## 4. Proposal

Each step is one slice through both sides, in this order: contract, core and API with tests, `sdk`, screen, one browser test from click to database. A step is done only when both sides are.

| Step         | The contract to agree first                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Table     | A refused plan answers `fields: [{ path, message }]`, as refused records do already, with paths such as `0.table`                              |
| 2. Columns   | The same with `2.column.name`; the list of types and the settings each takes come from `validation`, so both sides read one source             |
| 3. Relations | One change with the other table, the kind and a name for each side; the core makes the junction table and shows it in the plan                 |
| 4. Data      | In the record: the links to add and to remove, by id of the related record; written with the record, all or nothing. The junction stays hidden |

- Permissions for step 4: adding a link creates a junction record and removing one deletes it, so the rules of ADR 0011 for that table have to hold. This is the part to read most carefully.
- Steps 3 and 4 change the API, so they need a short design before code. No system table changes, as far as read.
- Nothing is copied: names and payloads above are ours, made from our own model.

## 5. Not checked

- Directus: the exact screens of the wizard, and choosing related records in the form.
- Strapi: whether every version restarts after saving; the builder page does not mention it, the quick start does.
- Supabase: relations and rows in its dashboard. PocketBase and Payload were seen only in search excerpts and are left out.
- Our own screens were read in code, not used.

[sq]: https://docs.strapi.io/cms/quick-start
[sb]: https://docs.strapi.io/cms/features/content-type-builder
[sc]: https://docs.strapi.io/cms/features/content-manager
[sr]: https://docs.strapi.io/cms/api/rest/relations
[dg]: https://directus.com/docs/getting-started/data-model
[dc]: https://directus.com/docs/guides/data-model/collections
[df]: https://directus.com/docs/guides/data-model/fields
[dr]: https://directus.com/docs/guides/data-model/relationships
[dn]: https://directus.com/docs/guides/connect/relations
[de]: https://directus.com/docs/guides/content/editor
[su]: https://supabase.com/docs/guides/database/tables
