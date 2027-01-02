# 0034. Jobs in the database, done by a worker

- Status: Accepted (2027-01-02). Asked to approve it, the owner answered with the rule of [ADR 0035](0035-free-software-only.md) and left the choice of tools to the agent; this one needs none
- Plan: [0019](../plans/0019-whole-project-in-lots.md), lot 8

## Context

Mail, calls to other servers, pictures and workflows take time or fail. Done inside a request they hold up the person who saves; done after it in memory they are lost when the process stops. Open case R12 asks what happens when a job runs twice.

## Decision

- A system table `sys_jobs` holds what must still be done: kind, input, state (`waiting`, `running`, `done`, `failed`), when it may run, attempts, the time until which a worker holds it, and the last error without record values.
- A job is stored in the transaction of the change that caused it. A change that is undone leaves no job.
- A worker takes the oldest waiting job with a row lock that skips what others have taken. It is an operation of the adapter, which declares whether it can.
- A worker holds a job for a limited time and extends it while it works. When a worker dies, the time runs out and another one takes the job.
- So a job can run twice. Each run gets the id of the job as its key, and every kind must say how it notices a repeat.
- A failed job is tried again after a growing pause, at most 5 times, and is then listed as failed until somebody tries it again on the screen.
- `apps/worker` is a second program with the same settings. With `WORKER=inside` the API does the work itself, so one command is enough for a small site.
- The first kind deletes what is over: sessions, sign-in counts and write keys. Workflows follow in lot 10.

## Not chosen

- Redis as the queue: it may lose what it holds (ADR 0023).
- A queue package: each one found brings its own tables or needs Redis, and the adapter would no longer be the only code with SQL. They were not compared in detail.

## Consequences

- Migration 012, a new package `jobs`, a package `program` for what both programs promise, and a screen. No package from outside.
- Another database needs a way to take one row without waiting for others.
- Jobs that are done are deleted after 7 days, or the table grows without end.
