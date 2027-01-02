# Plan: what the owner asked for, and the order to build it

- Status: the requests are the owner's; the order, the readings and the technical choices are Proposed
- Date: 2027-01-01
- The order in section 2 is replaced by [plan 0019](0019-whole-project-in-lots.md)
- Serves: [the vision](../vision.md)

## 1. What was asked

Collected from the owner's messages up to 2027-01-01. "Today" is read from the code; nothing was run for it.

| #   | Request                                                                                                       | Today                                                        | Slice |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----- |
| R1  | The admin enters, uses a sidebar to create a table, then its columns, then relations, then enters data        | API mostly there; screens do not lead from step to step      | 2-5   |
| R2  | Backend and frontend are built together in every step                                                         | Refusals do not name the input; many-to-many is not writable | 2-5   |
| R3  | What the system reads from a description is the user's to choose, such as the kind of primary key             | Written on `feat/record-ids`, not verified                   | 1     |
| R4  | Redis, pub/sub and workers, using the threads of Node.js                                                      | Only ADR 0023 and design 0010, for cache and pub/sub         | 6     |
| R5  | Steps, hooks, workflows, plugins and extensions, because description alone is not enough                      | Hooks in code only                                           | 7, 10 |
| R6  | A code editor (CodeMirror), so that people can handle and create more                                         | None                                                         | 8     |
| R7  | Any kind of product, not a list of known ones: social media, video, music, chat, blogs, donations, gateways   | The data part                                                | 9, 10 |
| R8  | A product becomes a mobile app                                                                                | None                                                         | 11    |
| R9  | Several runtimes: Node.js first, where pictures and mail stay; Go, Rust or Python for a service that needs it | None                                                         | 10    |
| R10 | Several database systems                                                                                      | One adapter, PostgreSQL, behind a neutral interface          | 12    |
| R11 | Self-hosted and operated by the owner first, then used as the cloud for customers, who sign up                | In development, not released                                 | 13    |

How it must feel: convenient, and not a language of its own. Nobody has to write code, everybody may.

## 2. Order

One branch and pull request for each row, or several where it passes 400 changed lines. A slice is done when the API, the screen and one browser test from click to database work. Undo of each: revert.

| #   | Slice                        | Backend                                                                                                           | Frontend                                                                               | Done when                                                                                  |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Primary key by description   | `idType`; a reference takes the type of its target ([ADR 0030](../adr/0030-record-ids.md))                        | The choice in the form for a new table                                                 | `verify` passes                                                                            |
| 2   | Create a table               | `label` in `create_table`; a refusal names its input                                                              | Sidebar with the tables; the name is proposed from the label; saving opens the columns | "Khách hàng" becomes `khach_hang` and its columns open; a used name is marked on its input |
| 3   | Create columns               | `meaning` ([ADR 0029](../adr/0029-column-meaning.md)); the refused column is named                                | Several columns saved at once; eight common kinds in front, the rest one click away    | Three columns saved in one go, or none of them                                             |
| 4   | Relations                    | One change for a many-to-many, with its junction table                                                            | Pick the table and the kind, name both sides                                           | Each kind is made without typing a technical name                                          |
| 5   | Enter data                   | Links of a many-to-many are written with the record, all or nothing, under the permissions of the junction table  | Related records are searched and picked, also among more than 1000                     | From "Create table" to a saved record with related records, in one browser test            |
| 6   | Events, jobs, Redis, workers | See section 3                                                                                                     | A screen of jobs: waiting, running, failed, try again                                  | The API is stopped while a job runs, and the job still ends after it starts again          |
| 7   | Steps and workflows          | An event starts steps in order; first steps: send a mail, call an address, change a record                        | Put steps together by choosing and filling in; a history of runs                       | "New order, then a mail" is made without code                                              |
| 8   | Write a step                 | Code runs apart from the server, with limits on time and memory and only granted permissions                      | CodeMirror, a test run with sample data, earlier versions                              | A written step is chosen in a workflow by somebody else; an endless loop is stopped        |
| 9   | Open it to the public        | End users sign up with a low role; files; access through relations, such as "members of the room"                 | Uploads; pages on an address apart from the admin                                      | A member reads the messages of their rooms and of no other                                 |
| 10  | Plugins                      | One protocol: JSON described by a schema, for Node.js inside and any language beside it; realtime, payment, media | Install, grant, switch on and off                                                      | One plugin in TypeScript and one in Go give steps to the same workflow                     |
| 11  | Mobile                       | Notifications; "what changed since"                                                                               | Installable website first, then a store app                                            | A chat made here is installed on a phone and gets a notification                           |
| 12  | Second database              | A second adapter; the tests of the contract run against both                                                      | -                                                                                      | The flow of slices 2 to 5 passes on both                                                   |
| 13  | Host it, then offer it       | Packaging, upgrade, backup; then an installation for each customer                                                | The first administrator signs up; later customers do                                   | The owner runs a product of their own on it before a customer does                         |

Slices 2 to 5 make the thing people can see and try. Slices 1 to 9 are the least that could be sold, in my judgement; 13 is what takes the money. The owner may move 13 forward with a few customers served by hand.

## 3. Redis, pub/sub and workers

The three do different work, and only the first may be lost:

| Part                 | Does                                                         | If it is lost                                                             |
| -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Redis cache, pub/sub | Keeps public answers; tells every instance at once           | Slower, or a little late                                                  |
| Jobs                 | Mail, pictures, calls to others, steps of a workflow         | Must not be lost: stored in the database with the change that caused them |
| Worker threads       | Heavy work on the processor, so that requests keep answering | The job is taken again                                                    |

- A message of pub/sub is not kept for a receiver that is away, so it only wakes a worker; the job itself is read from the database.
- Work that waits (mail, a call to another server) needs no thread: the event loop serves many at once. Threads are for work that computes.
- Redis stays optional, as in [ADR 0023](../adr/0023-redis-cache-pubsub.md). Without it workers ask the database at intervals.
- ADR 0023 and [design 0010](../design/0010-redis-cache-pubsub.md) cover the first row only. Jobs and workers need an ADR before code.

## 4. Needs the owner

| What                                                                                    | When           |
| --------------------------------------------------------------------------------------- | -------------- |
| A Redis client (`redis`, MIT, proposed in design 0010) and Valkey in development and CI | Before slice 6 |
| CodeMirror (MIT)                                                                        | Before slice 8 |
| Libraries for mail, pictures and isolating code: to be compared                         | Slices 7 to 9  |

## 5. Risks

| Risk                                                                                                  | Likelihood                              | Cost                           | Answer                                                                 |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| Everything is started and nothing finished                                                            | High                                    | No product to use or sell      | One slice at a time, each usable by itself                             |
| Written code reads secrets or other people's data                                                     | Medium                                  | Data leaked                    | Isolation is part of slice 8, not added later                          |
| Scripts on public pages act with the rights of a signed-in admin                                      | High if pages share the admin's address | The installation is taken over | A separate address in slice 9, before people write pages               |
| [Plan 0017](0017-direction-and-roadmap.md) says otherwise (no visual flows, page builder or realtime) | Certain                                 | Two directions                 | Plan 0017 keeps data safety and operation; the vision decides the rest |
