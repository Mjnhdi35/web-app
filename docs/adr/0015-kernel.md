# 0015. A kernel that builds the project from models

- Status: Accepted by the owner on 2026-12-29.
- Date: 2026-12-29

## Context

The owner asked for a kernel and core in which models describe the project, run in sequence and are programmed with objects. Today models describe data only, services are wired by hand and no module has a life cycle. The design is [0006](../design/0006-kernel.md).

## Decision

- A kernel in the core runs modules through `register`, `bootstrap` and `destroy`, ordered by what each needs.
- Descriptions are records in the database, with `bootstrap.json` for the system tables. They never hold code.
- One class, `ModelService`, serves every table from its model; a subclass holds only what differs.
- A request passes caller, model, permission, validation, hooks, adapter and output in that order.
- System models load at start; other tables on first use, checked by version.

## Not chosen

See section 9 of the design.

## Consequences

- `apps/api` wires modules instead of single services.
- The API no longer starts without its database, or when a migration is missing.
- [ADR 0014](0014-dynamic-endpoints.md) becomes a step on top of this kernel and waits for it.
