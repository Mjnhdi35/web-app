# 0036. Workflows: when this happens, do that

- Status: Proposed (2027-01-02)
- Plan: [0019](../plans/0019-whole-project-in-lots.md), lot 10
- Builds on [0034](0034-jobs-and-worker.md)

## Context

The owner asked for steps, hooks and workflows, so that an administrator can make things happen without code, and for mail to run inside Node.js. The proof of the lot is "a new order, then a mail".

## Decision (proposed)

- A workflow is a description in system tables: one event (a record of a table is created, updated or deleted), an optional condition, and steps in order. The condition is the filter the rest of the system already uses.
- The event is stored as a job in the transaction of the write. A write that is undone starts nothing, and a slow or failed step never holds up or undoes a write.
- Three steps come first: send a mail, call an address, create or change a record. A step declares its name, inputs and result, and the admin builds its form from that. Later steps, a person's own code and plugins use the same contract.
- An input is a fixed value or a field of the event or of an earlier step, chosen from a list. There is no expression language.
- A workflow is run with the rights of a role that is chosen for it, never with full access by default.
- Each run keeps its state and what each step did, without record values, for 30 days. A failed run goes on from the step that failed.
- A run carries its depth. A workflow started by a workflow more than 5 deep is refused and shown as failed.
- Mail goes through SMTP with `nodemailer` (MIT-0, free to use without conditions). The server and its password come from the environment; without them the mail step says so and fails.
- A call to an address refuses private and local networks unless the environment allows a host, follows no redirect, and ends after 10 seconds.

## Consequences

- One new package from outside, and one licence, MIT-0, added to the list CI allows.
- A job can run twice, so a mail can be sent twice when a worker dies right after sending. A call carries the id of the run and step as `Idempotency-Key`. SMTP has no such thing; this stays.
- Every write to a table with a workflow stores one more row.
- Not in this lot: schedules, branches, waiting for a person, and steps that run before a write.

## Not chosen

- Running steps inside the write: a slow mail server would hold locks.
- A ready-made workflow engine: a second system with its own tables and its own idea of rights. None was compared in detail.
