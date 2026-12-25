# Table and column definitions

Status: Draft for the owner. Sections 3 and 4 are the agent's proposal; nothing is agreed.

## 1. Requirement

F1 to F3 of [v1.md](../requirements/v1.md): a developer defines tables, fields (type, required, unique, default) and relations at run time.

## 2. What exists

Run on 2026-12-26: the built API, an empty database, the shop example.

A table is `name`, `description`, `columns`. The system adds `id` (auto-number integer, primary key).

| Column input         | Required | Meaning                                                                                         |
| -------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `name`               | yes      | `a-z`, `0-9`, `_`, at most 63 characters                                                        |
| `type`               | yes      | `integer`, `bigint`, `decimal`, `string`, `text`, `boolean`, `date`, `datetime`, `uuid`, `json` |
| `length`             | no       | `string` only, default 255                                                                      |
| `precision`, `scale` | no       | `decimal` only                                                                                  |
| `nullable`           | yes      | `false` means required                                                                          |
| `default`            | no       | A value of the column's type                                                                    |

Unique, check, index and relation are separate changes. Every change goes `POST /schema/plan`, then `POST /schema/apply`.

Worked: three tables, two relations, a nested create, delete refused while referenced.

## 3. Gaps

| #   | Gap                                                                                                       | Evidence                                          |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| G1  | A table description is stored but `GET /schema/tables/:name` does not return it, and it cannot be changed | `TableDefinition` has no `description`            |
| G2  | A column description cannot be set or read, although `sys_columns.description` exists                     | `columnSpec` in `changes.ts` has no `description` |
| G3  | Unique is not part of a column, though F2 lists it                                                        | `add_constraint` only                             |
| G4  | A relation takes two changes: add an integer column, then `add_relation`                                  | shop run                                          |
| G5  | Input and output differ: the output has `identity`, and unique is found in `constraints`                  | `GET /schema/tables/order_item`                   |
| G6  | `id` is always an integer; a UUID key cannot be chosen                                                    | `planner.ts`, `create_table`                      |
| G7  | Generated constraint and index names are unreadable (`sys_c59`, `sys_i7`)                                 | shop run                                          |

## 4. Proposal

### Model

No new system table and no migration for G1 to G4: the descriptions already have columns.

A column: `name`, `type`, `length`, `precision`, `scale`, `required`, `unique`, `default`, `description`.

### Contract

`ColumnModel` and `TableDefinition` gain `description`. The adapter gets no new operation for unique: it uses `addConstraint`.

### API

```json
{
  "kind": "create_table",
  "table": "product",
  "description": "Goods for sale",
  "columns": [
    {
      "name": "sku",
      "type": "string",
      "required": true,
      "unique": true,
      "description": "Stock code"
    }
  ]
}
```

- `required` replaces `nullable` (default `false`). `unique` defaults to `false`.
- A new change `add_reference` creates the column and the relation in one step: `table`, `name`, `target`, `reverseName?`, `required`, `onDelete`. The column is `<name>_id`.
- A new change `describe` sets the description of a table or a column.
- `GET /schema/tables/:name` returns every column in the same shape as the input.

### Errors and limits

Unchanged: an invalid name or default answers 400 naming the field; `unique` on data with duplicates is refused by the plan. A description is at most 1000 characters.

### Test ideas

- A column sent with every property is read back identical.
- `unique: true` refuses a second equal value.
- `add_reference` with `required: true` on a table with records is refused.
- A description change raises the table version.

## 5. Rejected

- A separate definition format beside the system tables: two sources to keep equal.
- Display settings (labels, widgets): no admin frontend yet.

## 6. Open

- UUID keys (G6) and readable names (G7): wanted in v1? Changing the key type later is costly.
- Built-in `created_at` and `updated_at`: not in the requirements.
- An ADR amending ADR 0008 follows once the shape is agreed.
