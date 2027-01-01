# Running, backing up and releasing

There is no staging or production environment yet. What follows for them is what must hold when they exist.

## Several processes

- `GET /health` says that the process runs, `GET /ready` that requests should be sent to it. `/ready` answers 503 after the database has not answered three times in a row, and at once when the process stops.
- A process stops on `SIGINT`, `SIGTERM` or the message `shutdown`, which process managers send on Windows. It answers for `DRAIN_SECONDS` more, then ends what runs for up to 8 seconds. The manager must wait longer than both together.
- Processes times `DATABASE_POOL` must stay below the connections the database allows. When 20 requests wait for each connection, the next one is refused with 503.
- A table changed through one process is known to the others within 2 seconds.
- Automatic times come from the clock of the process that writes, not from the database. Keep the clocks of the machines in step, and do not decide an order by times that two machines wrote.

## Databases

| Database   | Where                                                        | Who has the credential        |
| ---------- | ------------------------------------------------------------ | ----------------------------- |
| Develop    | `docker compose`, port 55432, public password                | Anyone with the repository    |
| Test       | The same server, one `app_test_<n>` database per test worker | The same; CI has its own      |
| Production | Its own server, never reachable from a dev machine           | The owner and the running app |

A production credential is never written to this workspace, its `.env` files or a shell the agent uses. The agent gets no access to production.

## Secret scanning

gitleaks (MIT) scans staged changes before a commit and the new commits of a pull request in CI; `.gitleaks.toml` holds the rules. Once per clone: install it (`winget install Gitleaks.Gitleaks`, `brew install gitleaks`), open a new shell and run `git config core.hooksPath .githooks`. The hook refuses to commit when gitleaks is missing; `git commit --no-verify` skips the hook, not the CI step.

## Backup and restore

Back up before every migration, and on a schedule. Keep the copies on a different machine and account from the database, so that one credential cannot destroy both.

```sh
pg_dump --format=custom --file=backup.dump "$DATABASE_URL"
pg_restore --no-owner --dbname="$RESTORE_URL" backup.dump
```

A backup counts only after it has been restored into an empty database and compared. Tried on 2026-12-25 with the development database, piping `pg_dump` into a new database: 15 tables, 13 `sys_tables` rows and 68 `sys_columns` rows on both sides. The two commands above, a backup kept off the machine and a production-sized restore have not been tried.

`DATABASE_URL=<url> pnpm run restore-drill` repeats that comparison: it dumps the database with the tools of the container that publishes its port, restores into a new database, compares the rows of every table, reads a record through the built API and removes the new database. It exits 0 only when all of it held. Build first. Writes during the drill show up as differences, so run it against a quiet database. It needs the server to run in a container on this machine, so it does not drill a managed database.

## Release and rollback

- Small changes, one purpose each.
- Try the release on a staging copy of production data first.
- Order: back up, run `db:migrate` (or start with `AUTO_MIGRATE=true`), start the new version, check `GET /health` and one real read.
- A migration file that has run anywhere is never edited: add a new one (a test pins the files).
- Migrations only go forward. Rolling back the code alone is safe only when the release added no migration and no schema change; otherwise restore the backup, which loses what was written since, or ship a new migration that repairs it. Say which before releasing.
