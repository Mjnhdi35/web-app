---
name: node-runtime
description: How JavaScript and Node.js behave at runtime (event loop, promises, events, HTTP server, signals, process exit). Use before writing or debugging code that touches servers, requests, streams, timers, signals, child processes or async work, and whenever a test is unexpectedly slow, hangs or is flaky. Also use it to explain why a process or server is slow to exit, does not stop after SIGTERM or SIGINT, or loses output, even when only an explanation is asked.
---

# Node.js at runtime

Types and lint cannot show these. When unsure, write a short script and run it on the installed Node.

## Event loop

- One thread runs all JavaScript. Synchronous work (`*Sync`, large `JSON.parse`, heavy loops) stalls every request.
- Promise callbacks run before the next timer or I/O event.
- An open server, socket or timer keeps the process alive. A process or test that will not end has one.

## Promises

- A rejection nobody handles ends the process. `await` it, return it or `.catch` it.
- `forEach` ignores returned promises. Use `for...of` (one at a time) or `Promise.all` (together).
- `Promise.all` rejects at the first failure but does not stop the other work. Pass an `AbortSignal`, or use `allSettled` to wait for all.
- An `async` event listener is not awaited, so its rejection is unhandled. Catch inside it.
- `fetch` resolves on 4xx and 5xx; check `response.ok`. Give outgoing calls a timeout: `AbortSignal.timeout(ms)`.

## HTTP server

- Express 5 passes a rejected handler promise to the error handler. A throw inside a timer or event callback bypasses it and crashes.
- After `response.headersSent`, status and headers cannot change; call `next(error)`.
- `app.listen` in Express 5 calls its callback with the error when listening fails.
- `server.close()` stops new connections and drops those idle at that moment. A keep-alive connection that finishes its request later stays open until it times out (`shutdown.ts` sweeps them).

## Process

- `process.exit()` drops pending asynchronous writes, including logs piped on Linux and macOS. Pipes are synchronous on Windows, so the loss does not reproduce there. Set `process.exitCode` and let the loop drain.
- Adding a `SIGTERM` or `SIGINT` listener removes the default exit, so the handler must end the process.
- On Windows, `child.kill('SIGTERM')` terminates the child without running its handler.

## Proof

A passing test can hide a runtime fault. Read test durations: seconds where milliseconds are expected means something is waiting on a timeout. Then run the built program and report responses, exit code and stderr.
