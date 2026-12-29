---
name: verify
description: How to check work in this repository and report the result. Use before saying a change is done, fixed or passing, before committing, when `pnpm run verify` or a CI check fails, when the Stop hook blocks with "Code changed since the last passing check", and when asked to verify, test or check something here. Also use it when asked what may be claimed from check results or from a log in `.logs/`, even if nothing is to be run, because some of those logs are left over from earlier runs.
---

# Verify

Run at the root:

```sh
pnpm run verify
```

It runs `format-check`, `lint`, `typecheck`, `build`, `test-built`, `smoke`, `e2e` and stops at the first failure. Exit 0 means all seven ran and passed, with no test skipped. The tests are the compiled JavaScript in `dist/`. It takes some minutes, so run it in a terminal tab.

The database tests are skipped without `DATABASE_URL`, and a skipped test fails the run. Start the database and pass the URL:

```sh
docker compose up -d --wait
DATABASE_URL=postgres://app:app@127.0.0.1:55432/app pnpm run verify
```

In PowerShell the second line is `$env:DATABASE_URL='postgres://app:app@127.0.0.1:55432/app'; pnpm run verify`.

## When a step fails

The output ends with the last lines of the failing step and its log path. Search that one log instead of reading it whole:

```sh
rg -n "FAIL|Error|error" .logs/test-built.log
```

Only the logs up to the failing step are from this run. Later files in `.logs/` are left over from an earlier run, so a `test-built.log` full of passes says nothing when `lint` failed. Report the later steps as not run.

While fixing, run the narrow command, then `verify` again:

| Failed         | Narrow command                                                    |
| -------------- | ----------------------------------------------------------------- |
| `format-check` | `pnpm exec prettier --write <files>`                              |
| `lint`         | `pnpm run lint`                                                   |
| `typecheck`    | `pnpm run typecheck`                                              |
| `build`        | `pnpm run build`                                                  |
| `test-built`   | `pnpm test <name>` or `pnpm test -t "<name>"` (both build first)  |
| `smoke`        | `pnpm run build`, then `pnpm run smoke` (it runs the built files) |
| `e2e`          | `pnpm run build`, then `pnpm run e2e`                             |

`pnpm run format` rewrites every file in the repository; name the files unless that is wanted.

Fix the cause. A skipped test, a looser rule, an `eslint-disable` added to silence an error, or a hand-written `.logs/verified` makes the check pass without the work being right. If a check itself looks wrong, say so and ask.

## When to run it

Run it once, when the code of the task is finished. Do not run any check when no code changed since the last pass: answering a question, editing documents, committing what already passed or repeating a report needs none. While working, run only the narrow command for what you changed.

`verify` records a hash of the code files. A later edit to code, including formatting, means the pass no longer describes the tree: run it again before reporting. A document edit does not; after one, `pnpm exec prettier --check <files>` is enough, and CI checks the rest.

A temporary file made for an experiment counts too when it is in a code folder. Keep scripts out of the repository: `lint` also reads `.logs/`, so a `.mjs` left there fails it. If one is in the tree, ask before deleting it, then verify.

## Runtime behaviour

`smoke` only calls `GET /health`, and CI does not start the app. When runtime behaviour changed, call the changed path once so it succeeds and once so it fails. In the Bash tool, after `pnpm run build`:

```sh
export ADMIN_TOKEN=$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")
export DATABASE_URL=postgres://app:app@127.0.0.1:55432/app
PORT=3917 node apps/api/dist/main.js > .logs/run.log 2>&1 & pid=$!
sleep 1
curl -s -w ' %{http_code}\n' http://127.0.0.1:3917/health
curl -s -w ' %{http_code}\n' http://127.0.0.1:3917/nope
curl -s -w ' %{http_code}\n' -H "Authorization: Bearer $ADMIN_TOKEN" http://127.0.0.1:3917/nope
kill $pid; wait $pid
cat .logs/run.log
```

The answers are `200`, then `401` without the token and `404` with it. The database must be running (`docker compose up -d --wait`); a route that reads data also needs `pnpm --filter @web-app/api db:migrate`.

- `run.log` must show `API listening on port 3917`. If it does not, the answers came from some other process on that port.
- On Windows `kill` ends the process without running the signal handlers, so this cannot show that shutdown works. `apps/api/src/http/shutdown.test.ts` covers closing the server; say that signal handling was not run.

## Report

State each command, its exit code, the number of tests passed and failed, the responses and stderr from a runtime check, and what was not run and why.
