# Running, backing up and releasing

There is no staging or production environment yet. What follows for them is what must hold when they exist.

## Several processes

- `GET /health` says that the process runs, `GET /ready` that requests should be sent to it. `/ready` answers 503 after the database has not answered three times in a row, and at once when the process stops.
- A process stops on `SIGINT`, `SIGTERM` or the message `shutdown`, which process managers send on Windows. It answers for `DRAIN_SECONDS` more, then ends what runs for up to 8 seconds. The manager must wait longer than both together.
- Processes times `DATABASE_POOL` must stay below the connections the database allows. When 20 requests wait for each connection, the next one is refused with 503.
- A table changed through one process is known to the others within 2 seconds.
- Automatic times come from the clock of the process that writes, not from the database. Keep the clocks of the machines in step, and do not decide an order by times that two machines wrote.

## Public answers and Redis

The answer of a public endpoint is kept for `CACHE_TTL_SECONDS` (60; 0 keeps none) and ends at once when its table changes (ADR 0023).

- One process needs nothing more. Several need `REDIS_URL`, or each may show public content that old.
- Redis and Valkey both work. In development, `docker compose up -d --wait` starts Valkey on port 56379; set `REDIS_URL=redis://127.0.0.1:56379` to use it.
- It holds nothing that must survive. When it is away, answers come from the database and the log says so once a minute. Only a start with a `REDIS_URL` that cannot be reached is refused.
- Give each installation a Redis database of its own (`redis://host/1`). Empty it with `FLUSHDB` after restoring a backup.
- Content changed by hand in the database shows after `CACHE_TTL_SECONDS`. Permissions, endpoints or tables changed by hand show after a restart.

`GET /changes` is a stream of server-sent events, open to everybody. `{"endpoint":"posts"}` says that what the public endpoint `posts` shows may have changed; nothing is repeated, so a page reads again after it connects. A process holds 1000 streams. A proxy must not buffer them.

## Jobs in the background

Work that should not hold up a request is kept in `sys_jobs` and done by a worker (ADR 0034). By default that is the API itself. To do it apart, set `WORKER=apart` for the API and start the program:

```sh
DATABASE_URL=... node apps/worker/dist/main.js
```

- As many workers may run as are needed; none takes the job of another. It needs the migrations, which the API or `db:migrate` applies.
- With `WORKER=apart` and no worker running, jobs only pile up.
- A job whose worker died is done again after a minute, so a job can run twice. After 5 failed attempts it waits on the screen Jobs for somebody to press "Try again".
- Every hour one job deletes ended sessions, old sign-in counts, old idempotency keys, and jobs done more than 7 days ago.

## One address

With `WEB_URL` the API answers `/api`, `/system`, `/health`, `/ready` and `/openapi.json` itself and passes everything else on to the web app. Without it nothing changes.

| Program | Setting                                                                                     |
| ------- | ------------------------------------------------------------------------------------------- |
| API     | `WEB_URL=http://127.0.0.1:3001`, `TRUSTED_PROXIES=127.0.0.1`                                |
| Web     | `API_URL=http://127.0.0.1:3000`, `ADMIN_URL=<the address people open>`, `BEHIND_PROXY=true` |

- The web app must not be reachable by others: it believes what the gateway says about where a request comes from.
- It calls the API by its inside address. When a wrong setting sends a request round, it is refused with 508.
- It costs time: about 3.4 ms at the median for 20 requests at once, measured on 2027-01-02 on the development machine with an answer of 20 KB and everything in one process. Large files and heavy traffic belong to a web server in front, with the same division of paths.
- Certificates are not handled here. A web server in front ends TLS, and its address belongs in `TRUSTED_PROXIES`.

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
