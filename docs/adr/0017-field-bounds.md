# 0017. Minimum and maximum of a number field

- Status: Accepted by the owner on 2026-12-29 ("cứ update db thoải mái như migration": update the database freely through migrations while developing).
- Date: 2026-12-29

## Decision

- `integer`, `bigint` and `decimal` fields take `min` and `max`, stored as field options.
- Migration `004-field-bounds` allows the two keys in `sys_field_options`.
- The core checks them on every write and refuses a change that existing records would break. No database constraint is made: a `check` constraint already does that when wanted.

## Consequences

- A write made straight in the database is not checked.
- Past 15 digits the comparison is approximate.
