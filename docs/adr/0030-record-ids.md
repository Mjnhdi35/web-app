# 0030. A table describes its primary key: a number or a UUID

- Status: Accepted
- Date: 2027-01-01
- Serves: [the vision](../vision.md), "One product, every device" and "One program first, services when needed"

## Context

Every table got an `id` of type `integer`, numbered by the database. A device without network, or another service, cannot make such an id, and it ends at 2,147,483,647. A first version of this decision gave every table a UUID instead. The owner corrected it:

> "Thật ra việc tạo primary key, như chọn kiểu number tự tăng, hoặc uuid string là việc mà hệ thống đã đọc mô tả và cho phép người dùng làm điều này"
>
> (Creating the primary key, such as choosing an auto-increment number or a UUID string, is something the system reads from the description and lets the user do.)

## Decision

- The kind of key is part of the description of a table: `sys_tables.id_type`, `integer` or `uuid`. Empty means `integer`, which is what every table made before has.
- `create_table` takes `idType`. Left out, it is `integer`. The admin asks for it in the form for a new table.
- It is chosen once. Changing it would rewrite every reference to the table.
- A column that refers to a table has the type of that table's key. `add_reference` takes it from the target; `add_relation` refuses a column of another type.
- A number is made by the database and never sent by a caller. A UUID is made by the core, version 7 from `randomUUIDv7` of Node.js, unless the caller sends one with a new record: any valid UUID, never in an update. One that is taken is refused with 409 and nothing is saved.
- System tables, `sys_users` among them, keep numbers.
- An id is never a secret and never grants access.

The default and the two values are proposals of the implementation; the choice by the user is the owner's.

## Which to choose

|                               | `integer`      | `uuid` (version 7)       |
| ----------------------------- | -------------- | ------------------------ |
| Made by a device or a service | No             | Yes                      |
| Runs out                      | 2.1 billion    | No                       |
| Size of a value               | 4 bytes        | 16 bytes                 |
| Readable, easy to say aloud   | Yes            | No                       |
| Shows                         | How many exist | When the record was made |

## Consequences

- A database made before is upgraded by migration `009-table-id-type`, which adds an empty column. No record changes.
- An id in the API and the SDK is a number or a string, depending on the table.
- Order by a UUID is the order of creation only to the millisecond: of 200,000 made in a row by Node.js 26.13.1, 99,927 were not greater than the one before. Ids made for one request are sorted, so they follow its records.
- A third kind, such as `bigint` or a key of text the user names, is one more value of `id_type` and its handling in the writer.

## Not checked

- The effect of UUIDs on speed; `pnpm run benchmark` uses numbers.
