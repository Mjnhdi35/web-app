# 0016. The API may migrate the system tables at start

- Status: Accepted by the owner on 2026-12-29.
- Date: 2026-12-29
- Changes: [ADR 0003](0003-content-schema-source-of-truth.md) (nothing is applied at start) for the system tables only.

## Context

The owner wants the app to check its database at start, bootstrap and migrate by itself, and reload without a restart, as the mechanism of the app.

## Decision

- With `AUTO_MIGRATE=true`, start creates the system tables of an empty database and applies pending migrations. The flag is off when unset; `.env.example` turns it on for development.
- Migrations run in one transaction under a database lock, so instances that start together take turns and a failed start leaves nothing behind.
- A database made by an older, unreleased model is refused. Nothing is deleted.
- Content tables still change only through plans (ADR 0003). No snapshot is applied at start; snapshots of content tables do not exist yet.
- A change of definitions already applies without a restart: an instance checks table versions at most every 2 seconds. `dev` restarts the process when code changes.

## Not chosen

- On by default: a new version would change a production database before anyone made a backup.
- Applying snapshots at start: not designed, and it can lose data.

## Consequences

- With the flag on, starting a new version changes the system tables without a preview. Back up first.
- A future migration that cannot run inside a transaction needs another way.
