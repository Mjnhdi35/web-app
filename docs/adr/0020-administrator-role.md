# 0020. A role that makes a user an administrator

- Status: Accepted
- Date: 2026-12-29

## Context

Only the holder of `ADMIN_TOKEN` can read definitions, change the schema, or manage users and roles. A signed-in user reaches `/data` and their own record only. An admin interface would need that token, which never expires and names no person. ADR 0013 states that the administrator is the token from the environment.

## Decision

- `sys_roles` gets `administrator`, false by default. It is set when the role is made.
- A session of a user with such a role may do everything the environment token may do.
- A machine token of that user may not.
- The environment token stays, for the first set-up and for recovery.
- This replaces the sentence of ADR 0013 quoted above. The rules of ADR 0011 for other roles do not change.

## Not chosen

- A flag on the user: access would come from two places.
- Grants on system tables: ADR 0011 refuses them, and a partial grant over roles could raise itself.
- Machine tokens with administrator access: a long-lived secret with full rights.

## Consequences

- A stolen administrator password now gives full control; the sign-in lock of ADR 0006 is the only guard against guessing.
- Schema changes record the user who made them.
- One migration, and one more read when such a user is authenticated.
