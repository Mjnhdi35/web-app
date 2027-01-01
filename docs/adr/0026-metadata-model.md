# 0026. Metadata model: names, columns and shared record schemas

- Status: Accepted by the owner on 2026-12-31
- Date: 2026-12-31

## Context

The owner asked to rework the database model from table names to data structures, to keep no separate database schema because several database systems are to be supported, and to have changes of metadata columns used by the whole project. Column names are repeated as text in several packages, and old migrations run the current parser of the core. The design is [0015](../design/0015-metadata-model.md).

## Decision

- System tables stay with the developer's tables and keep the `sys_` prefix.
- Migrations `001` to `008` are replaced by one baseline that holds built table models; later migrations use only types of the core.
- Each metadata record has one schema and type in `@web-app/validation`; a test holds it equal to `bootstrap.json`.
- Tables are renamed, field options move to `sys_fields.options`, schema changes refer to users and to each other, and tables gain a label, a display field and times (design, section 2).
- A boolean that says what something is starts with `is_`, under the same name from the database to the admin.
- The work is done in small slices that each leave the app working (design, section 7).

It replaces the table list of [ADR 0013](0013-system-model-3nf.md) and its ruling that a setting of some types is a key and value row. It takes over the field options of [ADR 0022](0022-metadata-revision.md); the revision and cache there are not affected.

## The owner's words

| Words                                                             | Translation                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| "Thay đổi toàn app mà nên không sợ. Ta dang thử nghiệm và tối ưu" | The change is app-wide, do not be afraid; we are experimenting and optimising. |
| "Tiếp tục tôi duyệt, nhưng nên thay đổi nhỏ từng phần"            | Continue, I approve, but change in small parts.                                |

## Not chosen

See section 8 of the design.

## Consequences

- Development databases are made again once, and their records are lost.
- Requests, answers and `/data/sys_*` change for callers.
- `options` is not in third normal form.
