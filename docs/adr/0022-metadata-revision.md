# 0022. One metadata revision, a compiled cache and field options in a column

- Status: Proposed
- Date: 2026-12-30

## Context

The owner asked to optimise the data structures and the database and to redesign the architecture. A request reads the database about 5 to 9 times, mostly for metadata that rarely changes, and only table definitions are cached. The design is [0009](../design/0009-core-restructure.md).

## Decision

- A system table `sys_meta` holds one revision, raised in the transaction of every write to definitions, permissions or endpoints.
- The core builds one immutable snapshot of compiled tables, grants and endpoints for a revision and replaces it when the revision rises ([0011](../design/0011-flows-and-structures.md)). Every request reads the revision, so no permission outlives its removal.
- The adapter gains `identify`, which answers the principal and the revision, and `bumpRevision`.
- Field options move from `sys_field_options` to `sys_fields.options`. This replaces that part of [ADR 0013](0013-system-model-3nf.md); the rest of it stands.
- The core is laid out by feature. The kernel and registry of [ADR 0015](0015-kernel.md) stay.

## Not chosen

See section 8 of the design.

## Consequences

- Two migrations, `009` and `010`; both keep the data and only go forward.
- `/data/sys_field_options` disappears.
- A metadata change made by hand in the database is seen only after a restart.
- A change to any metadata rebuilds the whole snapshot.
