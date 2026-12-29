# 0018. A field type for real numbers

- Status: Accepted by the owner on 2026-12-29 (asked for decimal, real, fraction, percentage and other numbers).
- Date: 2026-12-29

## Decision

- `float` is a new field type, `double precision` in PostgreSQL, about 15 significant digits. Infinity and NaN are refused.
- Exact numbers stay `decimal`. Give them as text to keep every digit.
- A percentage is a `decimal` with `min` and `max`; no type of its own.
- Migration `005-float` adds the type to `sys_fields`.

## Not decided

Fractions that stay exact (1/3) have no type in PostgreSQL. Complex numbers are not supported.
