# 0016: Create a table, then its columns: one design for backend and frontend, for any kind of system

- Status: Proposed on 2027-01-01. Nothing is built.
- Decision record: [ADR 0029](../adr/0029-column-meaning.md)
- Sources: [research 0012](../research/0012-building-flow.md); code of `main` at `bc9402e`, read and not run.
- It covers steps 1 and 2 of the flow in [plan 0018](../plans/0018-admin-build-flow.md). Relations and data entry get their own designs.

## 1. Requirement

The owner, 2027-01-01:

> "Admin vào dự án, sẽ có side bar menu chọn tạo bảng, sẽ xong và đến tạo cột, rồi lần lượt như thế"

(the admin enters, a sidebar offers creating a table; when that is done come the columns, and so on.)

> "be fe phải phối hợp"

(backend and frontend must work together.)

> "dự án của ta là 1 phần tự động hóa, đã có cấu hình, có mô tả ... hãy có góc nhìn rộng hơn vì ta đang dần mô tả lại toàn bộ nghành phần mềm. Ví dụ họ có thể dùng strapi làm ecommerce, làm như shopify, làm như landing page, làm như admin dashboard, hoặc sale force ... có thể dựng bất kỳ web nào làm bất kỳ thứ gì mà không có sự giới hạn"

(the project is partly automation, with configuration and description, so look wider: we are gradually describing the whole software industry. An admin may build a shop, a landing page, a dashboard or a CRM, any web system for any purpose, without limit.)

## 2. The wide view

### 2.1 A system is a set of descriptions

Every system named above is made of the same parts. Each part is a description stored as records, and the engine acts on it.

| Layer             | Describes                                   | State here                               |
| ----------------- | ------------------------------------------- | ---------------------------------------- |
| 1. Data           | Tables and columns, and what a column means | **This design**                          |
| 2. Relations      | How tables belong together                  | In the API; screen is step 3 of the flow |
| 3. Records        | Lists and forms, made from 1 and 2          | Built; step 4 of the flow improves it    |
| 4. Access         | Who reaches which records and fields        | Built; typed by hand in the admin        |
| 5. Interface      | Endpoints for a website or an app           | Built; no filter or sort for the caller  |
| 6. Screens, pages | How a page or a dashboard is composed       | Not described yet                        |
| 7. Behaviour      | States, what happens on a change            | Hooks in code only                       |
| 8. Connections    | Files, mail, payment, other systems         | None                                     |

Steps 1 and 2 are layer 1, and every other layer reads what they store. So the wide view puts three demands on them:

1. **A column says what it means, not only how it is stored.** `decimal` cannot tell a price from a weight. With the meaning stored, lists, forms, pages and endpoints can all act on it later without asking again.
2. **Everything the screen does is a change sent to one API.** No rule lives only in a screen. A ready-made shop or CRM is then only a list of the same changes, and the admin edits it like anything else.
3. **Nothing names an industry.** No `product` or `customer` in our code; those are the admin's words.

### 2.2 Judged by needs, not by a list of systems

The owner, 2027-01-01: "Quan trọng là không phải chỉ có 5 hệ thống bạn đọc, còn nhiều hệ thống và nền tảng web ngoài kia" (there are many systems and platforms out there, not only the five you looked at). So no list of systems is a measure of this design. A new system is judged by what it needs:

| It needs                              | Answer                                                      |
| ------------------------------------- | ----------------------------------------------------------- |
| To keep some kind of thing            | A table, whatever the business                              |
| A kind of value we do not know        | A raw type now; a new meaning, later also one from a plugin |
| Something to happen                   | A hook, a step or a workflow (2.3)                          |
| A screen, a page or an outside system | Layers 6 and 8, open to extension (2.3)                     |

Shops, landing pages, dashboards, CRM and booking were only used to look for gaps in steps 1 and 2; none was found in tables and columns.

### 2.3 What description does not cover

The owner, 2027-01-01:

- "nên ta mới phát triển để nó thật sự không bị giới hạn đó" (that is why we develop it, so that it truly is not limited)
- "Vì chỉ mô tả là không đủ, nên ta sẽ có step, hooks, workflow, plugin, extention để xử lý thêm mà" (description alone is not enough, so there will be steps, hooks, workflows, plugins and extensions to handle the rest)

What each word means is my reading, for the owner to correct when they are designed:

| Part      | Reading                                                                | Who uses it | Today                        |
| --------- | ---------------------------------------------------------------------- | ----------- | ---------------------------- |
| Hook      | Code that runs before or after a record is written                     | Developer   | Built, in code               |
| Step      | One finished action with inputs and a result, such as sending a mail   | Admin       | None                         |
| Workflow  | Steps in order, started by an event, put together on a screen          | Admin       | None                         |
| Plugin    | A package that is installed and adds steps, hooks, meanings or screens | Developer   | Modules (ADR 0015), in code  |
| Extension | The places in the system a plugin may add to                           | Developer   | Model classes and hooks only |

Steps 1 and 2 of the flow build none of these. They only keep the way open: the list of meanings is plain data, so a plugin can add to it and a step can ask for a column "of meaning email".

### 2.4 Convenience, not a language

The owner: "Ta sẽ không cố biến dự án thành thứ ngôn ngữ riêng vì ta hướng đến tiện ích cho người dùng, sự tiện lợi của phần mềm" (we will not turn the project into a language of its own; we aim at usefulness and convenience). This decides doubtful cases:

- The admin chooses and fills in. They never have to write code and always may, in a language that exists, in a code editor (plan 0018, slice 8). There is no notation of ours.
- Words on the screen are everyday words. Technical names, types and sizes are filled in and kept under "More".
- The shortest way works: a label makes a table; a label and a meaning make a column.
- Developers extend it in TypeScript, not in something we invent.

## 3. Model

### 3.1 Table

| The admin gives | Stored in                | Rule                                                                      |
| --------------- | ------------------------ | ------------------------------------------------------------------------- |
| Label           | `sys_tables.label`       | 1 to 100 characters, any language. Required in the screen, not in the API |
| Name            | `sys_tables.name`        | `^[a-z][a-z0-9_]{0,62}$`, unused, not starting with `sys_` or `pg_`       |
| Description     | `sys_tables.description` | Up to 1000 characters, may be left out                                    |
| Primary key     | `sys_tables.id_type`     | A number (the default) or a UUID, chosen once (ADR 0030)                  |

The screen proposes the name from the label: `Khách hàng` gives `khach_hang`. The admin may change it before saving.

`suggestName(label)` in `validation`: decompose accents (NFD) and drop them, `đ` to `d`, lower case, every run of other characters to `_`, trim `_`, cut at 63. When what is left does not start with a letter (Chinese, or digits first) it returns an empty text, and the admin types a name.

Automatic columns: one tick box, on by default, adds `created_at`, `updated_at`, `created_by`, `updated_by` (ADR 0021), sent as ordinary columns of `create_table`.

### 3.2 Column: meaning

A new optional setting `meaning` in `sys_fields.options`. It is what the admin picks; type and rules follow. The list is **data** in `validation` (`column-meanings.ts`), read by the core and the admin, so there is one source and no endpoint for it.

```ts
interface ColumnMeaning {
  readonly type: ColumnType;
  /** Settings that belong to the meaning; the column may not differ. */
  readonly fixed: { readonly format?: Format; readonly widget?: Widget };
  /** Filled in by the form; the admin may change them. */
  readonly suggested: {
    readonly length?: number;
    readonly precision?: number;
    readonly scale?: number;
  };
  /** What the form asks for besides label, name, required and unique. */
  readonly asks: readonly ('length' | 'scale' | 'min' | 'max' | 'choices' | 'default')[];
}
```

| Meaning        | Type       | Fixed             | Suggested             | Also asks         |
| -------------- | ---------- | ----------------- | --------------------- | ----------------- |
| `short_text`   | `string`   | widget `text`     | length 255            | length, default   |
| `long_text`    | `text`     | widget `textarea` | -                     | -                 |
| `whole_number` | `integer`  | -                 | -                     | min, max, default |
| `number`       | `decimal`  | -                 | -                     | min, max, default |
| `money`        | `decimal`  | -                 | precision 19, scale 2 | scale, min, max   |
| `percent`      | `decimal`  | -                 | precision 7, scale 2  | min, max          |
| `yes_no`       | `boolean`  | -                 | -                     | default           |
| `choice`       | `string`   | -                 | length 255            | choices, default  |
| `date`         | `date`     | -                 | -                     | -                 |
| `date_time`    | `datetime` | -                 | -                     | -                 |
| `time`         | `time`     | -                 | -                     | -                 |
| `email`        | `string`   | format `email`    | length 254            | -                 |
| `phone`        | `string`   | format `phone`    | length 32             | -                 |
| `link`         | `string`   | format `url`      | length 2048           | -                 |
| `slug`         | `string`   | format `slug`     | length 255            | -                 |
| `color`        | `string`   | format `color`    | length 7              | -                 |
| `structured`   | `json`     | -                 | -                     | -                 |

New formats: `phone` `^\+?[0-9 ()-]{5,32}$`; `color` `^#[0-9a-f]{6}$`; `url` only `http` or `https`, so a stored link can never run a script.

- `money` stores an amount and no currency: a shop with one currency needs none, one with several adds a `choice`. Scale 0 suits the dong.
- A column without a meaning stays valid: columns made before, by the API, or under "Advanced", where the admin picks a raw type such as `uuid`, `bigint` or `float`.
- File, rich text, several choices and place are not in the list: each needs something that does not exist yet.
- A new meaning is a new entry. Because an entry is plain data, meanings an admin defines could later move into a table.

### 3.3 What names a record

If the table has no display column, the first `short_text` among the saved columns becomes it, shown in the screen where the admin can change it. It is sent as a `describe` change in the same request. Step 4 picks related records by it.

## 4. Contract between backend and frontend

No new endpoint. `POST /schema/plan` and `POST /schema/apply` carry everything.

### 4.1 Changes

| Change         | Addition                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `create_table` | `label`                                                                                                 |
| `add_column`   | `column.meaning`; the same in the columns of `create_table`                                             |
| `alter_column` | `meaning`, null removes it. A new type that no longer fits the meaning is refused, not silently cleared |

`GET /schema/tables/:name` answers `meaning` on its columns. The SDK schema of a field gains `meaning`.

Step 1 sends:

```json
{
  "changes": [
    {
      "kind": "create_table",
      "table": "khach_hang",
      "label": "Khách hàng",
      "columns": [
        { "name": "created_at", "type": "datetime", "is_nullable": true, "auto": "created_at" }
      ]
    }
  ]
}
```

Step 2 sends one request for all columns, applied in one transaction:

```json
{
  "changes": [
    {
      "kind": "add_column",
      "table": "khach_hang",
      "column": {
        "name": "ho_ten",
        "label": "Họ tên",
        "meaning": "short_text",
        "type": "string",
        "length": 255,
        "widget": "text",
        "is_nullable": false
      }
    },
    { "kind": "describe", "table": "khach_hang", "displayColumn": "ho_ten" }
  ]
}
```

The screen writes type and settings out from the meaning, and the core checks that they agree. The core does not fill them in: a stored change then says everything, and a later edit of the list alters no old column.

### 4.2 Refusals that name the input

Today a refused change answers one sentence, so a form cannot mark the input. `SchemaError` gains `fields?: readonly FieldError[]`, the shape refused records already use:

```json
{
  "error": {
    "message": "khach_hang: the table already exists",
    "fields": [{ "path": "0.table", "message": "the table already exists" }]
  }
}
```

- The path is the index of the change **as sent**, then the key inside it: `2.column.name`.
- One sent change may become several (`is_unique` makes two). So `parseChanges` keeps with every change the index it came from.
- Problems found without the database (wrong names, settings that do not fit) are all reported at once. Of those that ask the database, the first stops the plan, as now.
- Status codes stay. Messages name tables and columns, never values.

| Refused                                                   | Path                       | Status |
| --------------------------------------------------------- | -------------------------- | ------ |
| Name malformed, reserved or used                          | `0.table`, `n.column.name` | 400    |
| Two columns of one request with the same name             | the second one             | 400    |
| Type, format or widget that does not match the meaning    | `n.column.meaning`         | 400    |
| `choice` without choices                                  | `n.column.choices`         | 400    |
| A required column without default while there are records | `n.column.is_nullable`     | 400    |
| Default outside the rules of the column                   | `n.column.default`         | 400    |
| The schema moved on since the plan                        | none                       | 409    |
| Another schema change is running                          | none                       | 409    |
| Not an administrator                                      | none                       | 403    |

`apply` receives the steps of the plan, so its indexes count steps, not what the form sent. The screen shows a refusal of `apply` as a message above the form and marks no input.

### 4.3 One button

The admin presses "Save"; the browser plans, then applies. It stops to show the plan when the plan is destructive or a step costs `rewrite`. Creating a table and adding columns are neither. On a 409 it plans once more, and applies only if that plan is harmless as well; otherwise it shows it. Nothing is skipped on the server: it still rebuilds the plan under the lock.

## 5. Screens

### 5.1 Sidebar

```text
+ Create table
Tables
  Khách hàng        -> its data
  Đơn hàng
System
  Data model, Endpoints, Users, Roles
```

- Tables by label, sorted, at most 1000 as today; a field filters them by name or label, which a system with many tables needs.
- A table opens on tabs: Data, Columns, and Relations once step 3 exists.
- Below 768 px the sidebar is a drawer. It is a `nav` landmark and works by keyboard.
- Only administrators enter the admin today; that does not change here.

### 5.2 Step 1, `/model/new`

Only the label is asked for. Under "More": name (proposed while typing the label, until the admin edits it), description, the tick box of 3.1. A refused name opens "More" and is marked there. "Save and add columns" creates the table and opens `/model/khach_hang/columns?new=1`. The table now exists in the sidebar, so leaving here loses nothing.

### 5.3 Step 2, `/model/:table/columns`

```text
Columns of Khách hàng                                [Save 2 columns] [Next]
  Họ tên      short text   required     saved
  Điện thoại  phone                     not saved   [edit] [remove]
  ------------------------------------------------------------------
  Add column:  [short text] [long text] [number] [money] [choice] [date] ...
               Label, Required, Unique      More: name, size, limits, default
```

- Eight common meanings are shown first (short text, long text, number, money, choice, date, yes or no, link), the others behind "All kinds".
- Only the label is required, and the choices of a `choice`. Required and unique are beside it; the name and what else the meaning asks for are under "More", filled in.
- "Add" puts the column in the list and makes no call. "Save" sends all unsaved ones together: all are made, or none.
- A refusal marks the column by its index and opens it with the message on its input.
- Leaving with unsaved columns asks first.
- "Next" opens relations; until step 3 exists it opens the data of the table. A table may be left without columns.

### 5.4 Where the code goes

| Package      | Change                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `validation` | `column-meanings.ts`, three formats, `suggestName`, `meaning` in `fieldOptions`                                 |
| `core`       | `requests.ts` (label, meaning, origin index), `planner.ts` (paths), `errors.ts`, `types.ts`, `apply.ts` (label) |
| `apps/api`   | `http/errors.ts` passes the `fields` of a `SchemaError`                                                         |
| `sdk`        | `meaning` and the new formats in the field schema; `ApiError` carries `fields` already                          |
| `ui`         | Sidebar; `ModelForm` takes problems from outside, to reopen a refused column                                    |
| `apps/web`   | The screens above; `usePlan` gains the one-button path; inputs for the new formats                              |

The adapter does not change.

## 6. Constraints

| Constraint                | How                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| No SQL in the core        | Meanings are made of the neutral types                                                                                                     |
| Declared capabilities     | Nothing new is assumed; changes stay in one transaction, as required today                                                                 |
| No schema change at start | None                                                                                                                                       |
| Preview of lost data      | Kept; section 4.3 only skips the stop when nothing is lost                                                                                 |
| Migration                 | None: `options` is JSON. An older version of the code would refuse a field with `meaning`, so going back means removing the meanings first |

## 7. Work, each part through both sides

| #   | Part                                       | Backend                                       | Frontend                                          | Seen working                                                                                 |
| --- | ------------------------------------------ | --------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Create a table                             | `label`, `fields` of a refusal, `suggestName` | Sidebar, step 1                                   | `Khách hàng` is made from the sidebar; a used name is marked on its input                    |
| 2   | Create columns                             | Meanings, formats, origin index               | Step 2                                            | Five columns of five meanings in one save; one refused name marks that column and saves none |
| 3   | The meanings in lists and forms of records | -                                             | Inputs and display for money, link, colour, phone | A record with each meaning is entered and shown                                              |

Plan 0017 (M1.2, M1.3, 1.4) also changes `planner.ts` and `services/change.ts`. The two must not be written at the same time.

## 8. Rejected

| Alternative                                          | Why not                                                                           |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| Only raw types, as today                             | The admin must know databases, and later layers must guess what a number is       |
| The core fills type and settings in from the meaning | The stored change would depend on the version of the list                         |
| New database types for money, phone and the like     | Every adapter would need them; they are the same types with rules                 |
| A new endpoint for each step                         | Two ways to change the schema; templates could not reuse them                     |
| Table and columns in one form                        | The owner's flow finishes the table first                                         |
| Save each column at once                             | One request and one history entry per column, and half a table after a refusal    |
| Ready-made tables for a shop or a CRM now            | Useful later as lists of changes; it would put an industry into the product first |

## 9. Test ideas

- `suggestName`: `Khách hàng`, `Đơn hàng`, ` A--b`, 200 characters, `商品`, `2024 sales`, an emoji.
- Every meaning makes a column the core accepts; each with a wrong type, format or widget is refused at `meaning`.
- Paths: third of five changes refused, with an earlier one that expands into two (`is_unique`).
- Two bad columns in one request give two entries.
- `javascript:` and `data:` links are refused.
- `describe` with a display column made in the same request.
- Two administrators create the same name at once: one succeeds, the other sees its input marked after planning again.
- A column made before this change, without a meaning, still loads, and is edited.
- Browser: table, five columns, a refused name, leaving with unsaved columns; the same by keyboard.

## 10. Not checked

- Nothing was run. That one plan may create a column and name it as display column was read from the planner, not tried.
- Whether the shadcn sidebar needs a new package.
- Other scripts than Vietnamese in `suggestName`.
- Precision of large `decimal` values from the database to the browser and back.
