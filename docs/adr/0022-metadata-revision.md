# 0022. One metadata revision, and what is worked out from it kept in memory

- Status: Accepted
- Date: 2026-12-30, accepted 2027-01-02

## Context

The owner asked to optimise the data structures and the database and to redesign the architecture. A request reads the database about 5 to 9 times, mostly for metadata that rarely changes, and only table definitions are cached. The design is [0009](../design/0009-core-restructure.md). Asked on 2027-01-02 to approve this and [0023](0023-redis-cache-pubsub.md), the owner answered: "ok commit rồi tiếp" (ok, commit, then go on).

The layout of the core and the field options, which this record once held too, were settled since: [ADR 0031](0031-packages-by-responsibility.md) and migration `004`.

## Decision

- A system table `sys_meta` holds one revision, raised in the transaction of every write to definitions, permissions or endpoints, as its last statement. Applying migrations raises it too.
- An endpoint and a grant are kept in memory for one revision, read from one snapshot of the database. Every request that needs one reads the revision first, so no permission outlives its removal, in any process.
- Table definitions are kept the same way. Where no permission hangs on it, the revision is asked at most every 2 seconds.
- Each endpoint, grant and table is loaded when it is first asked for, not all of them together: a change costs only what is used again, and memory has a limit.
- The role of a user is read for each request. Giving somebody another role does not raise the revision.
- The adapter gains `revision` and, in its writers, `raiseRevision`. `tableVersion` goes.

## Not chosen

- One snapshot of everything, built again after each change: with a thousand tables one small change would read them all.
- `identify`, one query for the principal and the revision: it saves one short query for signed-in callers and ties two questions together. It can be added when a measurement asks for it.
- Section 8 of the design has the others.

## Consequences

- Migration `013`; it keeps the data and only goes forward.
- A metadata change made by hand in the database is seen only after a restart, or after the revision is raised by hand too.
- Two changes of permissions or endpoints wait for each other for the length of one commit.
