# 0006. Users, sessions and machine tokens

- Status: Accepted (by the owner, 2026-12-26)
- Date: 2026-12-25

## Context

Task T15 of plan 0004. Until now one administrator token from the environment opens every endpoint. Requirements v1 names the actors (owner, operators, end users of the built application, machines with tokens, anonymous visitors) and leaves open whether operators and end users share a table. Roles and permissions are task T16.

## Decision

### One kind of user

Operators and end users are records of one system table, `sys_users`. What each may do comes from roles (T16), not from the table they are in. A developer who needs profile data makes their own table and refers to the user id.

`sys_users`: `id`, `email` (unique, stored lower case), `password_hash`, `disabled`, `failed_sign_ins`, `locked_until`.

### Passwords

Hashed with `scrypt` from `node:crypto`, so no package is added. Each user has their own salt. The parameters follow the OWASP Password Storage Cheat Sheet, are checked against it when implemented, and are stored with the hash so they can be raised later.

### Sessions and machine tokens

Both are random 256-bit values sent as `Authorization: Bearer`. Only their SHA-256 digest is stored, so reading the database does not reveal a usable token. A value is shown once, when it is made.

| Table          | For                    | Expiry                              | Ends early by                              |
| -------------- | ---------------------- | ----------------------------------- | ------------------------------------------ |
| `sys_sessions` | A person who signed in | Always; 7 days unless configured    | Sign-out, disabling the user, new password |
| `sys_tokens`   | A program              | Chosen when made; may be left empty | Revocation, disabling the user             |

A machine token belongs to a user and has a name.

### Who creates users

Only an administrator. There is no self-registration and no password reset by email in v1; both need sending mail.

### Until roles exist

The administrator token stays and is how the first user is made. A signed-in user may only sign out and read their own record. Every other endpoint refuses them: access is denied until T16 grants it.

### Guessing

An unknown email and a wrong password get the same answer. After 10 failures in a row the user is locked for 15 minutes. The count is in the database, so it holds with several instances.

### System tables stay readable

System tables can be read through the API. `password_hash` and token digests are never returned, and cannot be used in a filter or a sort.

## Not chosen

- Signed stateless tokens (JWT): they stay valid until they expire, even after sign-out or a password change.
- Separate tables for operators and end users: two sign-in paths and two permission systems to keep correct.
- Cookies: there is no browser client yet. The admin frontend decides this with its CSRF protection.
- A hashing package (argon2, bcrypt): a native dependency where the standard library is enough.

## Consequences

- Every request with a session or token reads the database once.
- Anyone who knows an email address can lock that user out for 15 minutes by guessing wrongly. Limiting by network address is left to the reverse proxy.
- The new tables need system table migration 002.
- A lost password is set again by an administrator.
