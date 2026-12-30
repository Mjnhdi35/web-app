# 0014. Endpoints defined at run time

- Status: Accepted by the owner on 2026-12-29
- Date: 2026-12-29

## Context

The owner wants APIs created at run time, with their HTTP methods stored in the database and each one public or open only with a permission. Today every table has `/data` endpoints behind a token, and nothing can be called without one. ADR 0011 left anonymous access out. The design is [0005](../design/0005-dynamic-endpoints.md).

## Decision

- An endpoint is a stored definition over one user table. It holds data only, never code or SQL.
- Methods are `get`, `post`, `patch` and `delete`. Each has its own access: public, or a list of roles. Without either, only the administrator may call it.
- Each method lists its fields and may have a filter. That is the whole grant: calling an endpoint needs no permission on the table.
- Endpoints are called under `/api/:name`, the only path besides `/health` and signing in that accepts a request without a token.
- The core turns a method into the access of ADR 0011, so records are enforced in one place.
- Four new system tables, added by migration `008`.

- Added on acceptance, the owner's choice: a public method is `get` or `post` only. `patch` and `delete` always need a role or the administrator, because nothing limits how often a stranger calls.

## Not chosen

See section 8 of the design.

## Consequences

- There are two ways to reach a table: `/data` by role permissions, and `/api` by endpoint. Who can reach a record must be answered from both.
- This adds anonymous access, which ADR 0011 did not have.
- Without a rate limit, public methods can be flooded.
- Plan 0010 lists custom endpoints as out of the MVP, and its public role is covered by public methods here. It has to be updated when this is accepted.
