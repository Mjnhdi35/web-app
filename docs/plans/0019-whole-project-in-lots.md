# Plan: the whole project, cut into lots

- Status: Approved by the owner on 2027-01-01 ("Oke commit và làm trong nhánh này. Làm từng lô kỹ hơn, senior hãy làm theo plan": commit, work on this branch, do each lot with more care, senior follows the plan). What a lot lists under "Needs the owner" is still asked when it starts
- Date: 2027-01-01
- Serves: [the vision](../vision.md). Replaces the order in section 2 of [plan 0018](0018-admin-build-flow.md); its list of requests stays.

The owner, 2027-01-01: "Hãy lên kế làm toàn bộ, chia từng lô ra để làm ngoài ra kêu staff lên plan cho senior làm. Ví dụ làm thư viện để cả dự án dùng, ví dụ isolate vm để chạy worker, hoặc nhiều thứ khác. Ví dụ dsa dùng để tối ưu" (plan all of it, cut into lots; have staff write plans for senior to carry out; for example libraries the whole project uses, an isolated VM to run workers, data structures and algorithms to optimise). The choices below were proposed by the agent.

## 1. How a lot is carried out

1. **Staff** completes the brief of the next lot against the code as it is then, and names its main risk. Briefs of later lots stay short, because the code will have moved.
2. The **owner** approves what the lot lists under "Needs".
3. **Senior** builds it: backend, database and screen together, with the tests in the same change.
4. The checks run when the owner asks. The next lot starts from `main` after the merge.

A lot is one or more pull requests of fewer than 400 changed lines. Undo is a revert; a lot with a migration also says how its tables go.

## 2. The lots

| Lot | Name                      | Gives                                                                                                      | After  | Needs the owner                       |
| --- | ------------------------- | ---------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------- |
| 1   | Nothing typed is lost     | No silent overwrite; signing in again keeps the form                                                       | -      | -                                     |
| 1b  | Packages and layers       | No god package or function; [design 0017](../design/0017-packages-and-layers.md)                           | 1      | ADR 0031                              |
| 2a  | Addresses without clashes | `/system` and `/admin`, so that one address can serve all; [plan 0020](0020-one-address-many-processes.md) | 1      | ADR: addresses                        |
| 2   | The admin's frame         | Sidebar, colours, light and dark, density                                                                  | 2a     | An icon package, or plain drawn icons |
| 3   | Create a table            | Label first, proposed name, refusals at the input                                                          | 1b, 2  | -                                     |
| 4   | Create columns            | Kinds in plain words, several in one save                                                                  | 3      | ADR 0029                              |
| 5   | Relations                 | All three kinds without technical names                                                                    | 4      | -                                     |
| 6   | Enter data                | Linked records in the form, search in long lists, own columns and order                                    | 5      | -                                     |
| 7   | A safe base               | Time limits, sign-in limit, paging that stays fast                                                         | 1      | Which proxies are trusted             |
| 7b  | Several processes         | Ready check, pool size, two processes tested; plan 0020                                                    | 7      | -                                     |
| 7c  | One address               | The API passes pages on to the web app; plan 0020                                                          | 2a, 7b | A proxy package, perhaps              |
| 8   | Jobs and workers          | Work that survives a restart, in a process of its own                                                      | 7      | ADR for jobs                          |
| 9   | Redis                     | Public cache, notice between instances, live changes                                                       | 8      | `redis`, Valkey                       |
| 10  | Steps and workflows       | "When this happens, do that" by choosing                                                                   | 8      | A mail package; ADR                   |
| 11  | Write a step              | Code editor and an isolated place to run it                                                                | 10     | `codemirror`, `isolated-vm`; ADR      |
| 12  | Files and pictures        | Uploads; resizing on threads                                                                               | 8      | `sharp` and its licence; storage      |
| 13  | The public                | End users sign up; "members of the room" rules                                                             | 7      | ADR: access through relations         |
| 13b | Applications              | One backend for many applications, each with its limits; plan 0020                                         | 7c, 13 | A migration                           |
| 14  | Pages                     | Pages put together by choosing, on an address apart from the admin                                         | 12, 13 | ADR: pages as descriptions            |
| 15  | Plugins                   | Install, grant, switch off; any language beside Node.js                                                    | 10, 11 | ADR: protocol                         |
| 16  | Run it and offer it       | Packaging, upgrade, backup, then an installation per customer                                              | 13     | A licence, a server; ADR: customers   |
| 17  | Mobile                    | Installable website, notifications, then a store app                                                       | 9, 14  | Store accounts                        |
| 18  | A second database         | A second adapter passing the same tests                                                                    | 6      | Which database                        |

- **Something to show:** lots 1 to 6.
- **Something to sell, in my judgement:** lots 1 to 8, 10, 12, 13 and 16, first to a few customers served by hand. Lots 9, 11, 14, 15, 17 and 18 make it wider.
- **Side by side:** lot 2 touches only the admin and lot 1b only the server, so they may run together once 2a is merged. Everything else goes one at a time, since two writers on the same files cost more than they save.

## 3. Libraries the whole project uses

A package starts with the lot that first calls it and holds only what has a caller. Layers, the parts taken out of `core` and the rules against god packages are in [design 0017](../design/0017-packages-and-layers.md).

| Package                  | Holds                                                                                      | First used in |
| ------------------------ | ------------------------------------------------------------------------------------------ | ------------- |
| `@web-app/structures`    | Data in memory: bounded map, graph, order keys                                             | 1b            |
| `@web-app/flow-control`  | Limiter, token bucket, single flight, waiting before a retry                               | 1b            |
| `@web-app/jobs`          | The contract of a job, the worker loop, the pool of threads. Storage is behind the adapter | 8             |
| `@web-app/adapter-redis` | The only code that knows Redis (ADR 0023)                                                  | 9             |
| `@web-app/outgoing`      | One checked client for calls to other servers: no private addresses, time and size limits  | 10            |
| `@web-app/runner`        | Runs code people wrote, apart from everything else                                         | 11            |

### 3.1 Threads and isolation are two things

| Tool             | Is for                                           | Is not                                                               |
| ---------------- | ------------------------------------------------ | -------------------------------------------------------------------- |
| Worker process   | Mail, calls, steps: work that waits              | Faster computing                                                     |
| `worker_threads` | Our own heavy computing: pictures, large imports | A wall: code in a thread can reach files and the network             |
| `isolated-vm`    | Code people wrote, without access to Node.js     | Enough alone: its authors advise a process apart from critical parts |

So written code runs in an isolate, inside a process of its own that holds no database address and no secret, with limits on memory and time. It asks the API for data with a token that carries only what was granted.

`isolated-vm`, read from its npm page on 2027-01-01: version 7 is for Node.js 26, which we run; licence ISC, allowed here; it is in **maintenance mode**; it needs `--no-node-snapshot`, and a compiler when no built copy fits. It therefore sits behind our own contract. Lot 11 starts with a trial on Windows and Linux against `quickjs-emscripten` (MIT, WebAssembly, so nothing to compile), and the ADR records the result.

### 3.2 Packages to approve when their lot starts

[ADR 0035](../adr/0035-free-software-only.md) holds the rule and the choices; where the table below differs, the ADR counts.

| Package                | Licence    | Remark                                                                                                    |
| ---------------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| `redis`                | MIT        | Proposed in design 0010                                                                                   |
| `isolated-vm`          | ISC        | Native code, maintenance mode                                                                             |
| `codemirror`           | MIT        | Loaded only on the screen that edits code                                                                 |
| `sharp`                | Apache-2.0 | Brings libvips (LGPL), left out of the repository until now: a licence decision                           |
| `nodemailer`           | MIT-0      | Permissive, but not in the list of `check-licenses.ts`: a licence decision                                |
| `lucide-react`         | ISC        | Icons; the shadcn components expect it                                                                    |
| `pg-boss` (not chosen) | MIT        | A ready job queue, but PostgreSQL only and with migrations of its own; compared again in the ADR of lot 8 |

## 4. Algorithms and data structures, where they pay

Each enters with the lot that needs it and a measurement before and after. `pnpm run benchmark` already times reads at 1 million records. The full choice, with what was not chosen, is in section 6 of [design 0017](../design/0017-packages-and-layers.md).

| Problem                                            | Today                                               | Use                                                                            | Lot   |
| -------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------ | ----- |
| Deep pages get slower                              | The database skips N records                        | Continue after the last record seen (keyset), so an index finds the place      | 7     |
| "Contains" reads the whole table                   | `ilike '%...%'`                                     | A trigram index, chosen per column, behind a capability of the adapter         | 6     |
| One parent's records crowd out another's           | One limit for the whole page                        | First N per parent, asked of the database                                      | 6     |
| Order by hand                                      | None                                                | Order keys that leave room between two neighbours, so a move writes one record | 6     |
| Too many sign-in attempts                          | A lock anyone can cause                             | Token bucket per address and account                                           | 7     |
| More work than the machine can take                | No limit on waiting                                 | Bounded queue with a limit on what runs at once; refuse early                  | 7, 8  |
| Retries all at the same moment                     | No retries                                          | Exponential waiting with a random part                                         | 8     |
| Which step or table comes first; is there a cycle  | By hand                                             | Topological order of a graph                                                   | 10    |
| What a cascade or a rule through relations touches | Direct relations only                               | Search through the graph of relations, with a depth limit                      | 13    |
| Definitions read again and again                   | Solved: least recently used map, checked by version | Keep                                                                           | -     |
| Counting unique viewers of large media             | None                                                | An estimate (HyperLogLog), only when exact counting was measured as too slow   | Later |

Most speed comes from fewer and better database queries, not from clever structures in JavaScript. A structure without a measurement is not built.

## 5. Briefs for senior

### Lot 1. Nothing typed is lost (half written, nothing run)

- **Written:** an update may carry `expected`, the fields as they were read; 409 names those that changed (`core/src/records/write.ts`, SDK, `record-form.tsx`, `expected.test.ts`). The guard `use-unsaved-guard.ts` exists and nothing calls it.
- **To do:**
  1. `lib/client.ts`: on 401 open a sign-in dialog over the page, then repeat the call. The dialog is for the same account.
  2. `ModelForm`: call the guard while the form differs from its start.
  3. Browser tests: two people change one field; the session ends while typing.
- **Done when:** the second person sees both values and nothing is overwritten; the typed text is saved after signing in again.
- **Risk:** reading `expected` must not tell what a hidden field holds. A test covers it.

### Lot 1b. Packages and layers

- The five steps of section 7 of design 0017, each a pull request or more. Step 1 first: move the misplaced parts and add the layer test.
- **Done when:** no folder or package circle, no function above the limits outside the list, `core` is gone, and the existing tests pass without a change to what they assert.
- **Risk:** a move that also changes behaviour. Such a pull request only moves.

### Lot 2. The admin's frame

- Sidebar: "Create table", the owner's tables, data model, endpoints, users, roles; a drawer on a phone.
- Appearance: light, dark or as the system; six accent colours; density; corners; text size. Kept in the browser and applied before the first paint, as the guide of Next.js describes.
- One page heading and one set of tabs (Data, Fields, Relations) for a table.
- **Done when:** every screen works at 375 px and by keyboard, text passes contrast AA in each accent, and a reload does not flash.
- **Risk:** browser tests find links by name and the sidebar doubles them. They must look inside the navigation; what they assert stays.

### Lot 3. Create a table

- `model`: `suggestName("Khách hàng")` is `khach_hang`.
- `SchemaError` names the input (`table`, `column.name`) from `parseChanges` and `buildPlan`.
- `/model/new`: label, proposed name, primary key, a tick box for created and updated times. Saving opens the fields.
- `usePlan`: applies at once, and shows the plan only for a deletion, a loss or a rewrite. A 409 plans once more.
- **Done when:** a used name is marked on its input and the rest stays filled in.
- **Risk:** applying at once must never skip the confirmation of a loss. Deleting an empty column still asks.

### Lot 4. Create columns

- Kinds in plain words, eight in front; settings that fit the kind; several columns in one save, all or none; the refused one is marked.
- The first text column names the records.
- **Done when:** three columns are saved in one go, and one wrong name saves none.
- **Risk:** `meaning` becomes stored data. ADR 0029 is decided first.

### Lot 5. Relations

- One change for a many-to-many: junction table, two required relations, a unique pair, both names.
- The screen asks "each book has one shelf" or "many"; what happens on deletion is chosen in words.
- **Done when:** each of the three kinds is made without a technical name.
- **Risk:** a cascade deletes more than people expect. The sentence names the table that loses records.

### Lot 6. Enter data

- `{ "tags": { "add": [..], "remove": [..] } }` in the same transaction as the record, under the permissions of the junction table.
- Search for related records on the server; first N per parent; order by hand; shown columns chosen per person.
- Decimals with too many digits are refused, not rounded.
- **Done when:** one browser test goes from "Create table" to a record with linked records.
- **Risk:** links written past the permissions of the junction table. Tested with a role that lacks them.

### Lot 7. A safe base

- Statement time, pool size and waiting for a connection as settings with safe defaults; 503 when full.
- Token bucket for sign-in; one answer for "no such table" and "not allowed"; `nosniff` and `Cache-Control`.
- Keyset paging in the query, the SDK and the admin.
- **Done when:** the last page of 1 million records takes about as long as the first, and a stranger cannot lock out an account.
- **Risk:** behind a proxy every caller has one address. The trusted proxies are a setting.

### Lot 8. Jobs and workers

- ADR, then `sys_jobs` by migration. A job is stored in the transaction of the change that caused it.
- A second program, `worker`, takes jobs so that two workers never take the same one; time limit, retries, a list of the failed.
- Screen: waiting, running, failed, try again.
- **Done when:** a worker is killed during a job and the job ends after the restart.
- **Risk:** a job can run twice after a crash. Every handler gets a key to notice it, and a test runs one twice.

### Lots 9 to 18, in outline

| Lot | Build first                                                            | Done when                                                                             | Main risk                                                   |
| --- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 9   | Cache and bus contracts, a version inside the process, then Redis      | Redis is stopped and every answer stays right                                         | A stale cache that shows what was withdrawn                 |
| 10  | Event, condition, three steps (mail, call, change a record), history   | "New order, then a mail" without code                                                 | A workflow that starts itself: depth limit                  |
| 11  | The trial of section 3.1, then editor, test run, earlier versions      | An endless loop and a memory bomb are stopped and requests keep answering             | Code that escapes: process without secrets                  |
| 12  | File records, local storage, a contract for object storage, then sizes | A large picture is resized while requests keep their response time                    | Uploaded files that run as scripts: an address of their own |
| 13  | Rules through relations, sign-up with a low role, mail confirmation    | A member reads the messages of their rooms and no others                              | A rule that leaks or is slow: limits and a benchmark        |
| 14  | Page as a tree of blocks, a preview, publish                           | A landing page and a list with details are made by choosing                           | Scripts in pages reaching the admin: a separate address     |
| 15  | Protocol, then one plugin in TypeScript and one in Go                  | Both give steps to one workflow                                                       | Rights wider than needed: listed and granted at install     |
| 16  | Image, first administrator, upgrade and restore as commands            | The owner runs a product of their own for two weeks, with one upgrade and one restore | Customers before operation is proven                        |
| 17  | Installable website and notifications                                  | A chat made here gets a notification on a phone                                       | Store rules for apps made from templates                    |
| 18  | Tests of the adapter contract, run against both                        | Lots 3 to 6 pass on both                                                              | Features only PostgreSQL has: declared capabilities         |

## 6. Risks of the whole

| Risk                                          | Likelihood | Answer                                                 |
| --------------------------------------------- | ---------- | ------------------------------------------------------ |
| Many lots begun, none finished                | High       | One at a time; a lot ends with something usable        |
| Libraries built for uses that never come      | Medium     | No package without a caller in the same lot            |
| Lots 10 to 15 delay the first paying customer | High       | The owner may move lot 16 forward once 1 to 8 are done |
| The plan ages                                 | Certain    | Staff completes each brief when its lot starts         |

## 7. State on 2027-01-01

Branch `feat/record-ids`. Committed: the documents, the primary key by description (`74c3bd2`) and lot 1 (`c9f4744`); `verify` passed on both together with 761 tests and 40 browser tests. Lot 1b is done: `core` is gone, its parts are nine packages in layers, and eight files are left on the lint list of oversized functions. Lot 2a is done ([ADR 0032](../adr/0032-addresses-without-clashes.md)). Lot 2 is done: sidebar, drawer, appearance and tabs; icons are drawn here, without a package; the tab for relations comes with lot 5. Lot 3 is done: a table is made from its label, harmless changes apply at once, and a refusal is shown at its input. Lot 4 is done ([ADR 0029](../adr/0029-column-meaning.md)): kinds in plain words, several fields in one save, all or none. Lot 5 is done: a tab for relations asks in sentences, `link_tables` makes the table in between, and `delete_column` with `withRules` also drops what that column alone carries. Lot 6 is done but for two parts: links are written with the record under the permissions of the junction table, related records are searched on the server, a relation can return the first so many for each record, people choose their columns, and a decimal with too many digits is refused. Left of it: order by hand, which needs a decision on where the order is stored, and the trigram index for "contains", which needs an extension of PostgreSQL and a measurement.

Lot 7 was begun meanwhile (`16aa744`): limits, retries, paging by the last record, sign-in races and one answer for a missing and a forbidden table; 838 tests and 39 end-to-end tests passed, and the benchmark. Since then: wrong passwords count for a user and an address together ([ADR 0033](../adr/0033-sign-in-limit-by-address.md)), and a create sent twice with one `Idempotency-Key` happens once. Times are read with their microseconds, so paging by them neither repeats nor skips. Lot 7b is done: `/ready`, stopping without a lost request, a bounded queue for connections, and a definition read again when another process changed it, tested with two processes on one database. Lot 7c is done: `WEB_URL` lets one address serve the API and the admin, written with the HTTP client of Node.js, so no package was added; choosing by host name comes with lot 14. Lot 8 is done: `sys_jobs` (migration 012), the program `worker` and the screen Jobs; a test kills a worker in the middle of a job and another one ends it. Lot 9 was begun with a measurement on 2027-01-02 (development machine, 1,000 records, pages of 20): one anonymous read of an endpoint sent 17 statements, 9 of them only to ask for definitions again. They are now read in one snapshot: 10 statements, and about 360 instead of 250 requests a second with 20 at once. Then the revision of ADR 0022 (migration 013) and the cache, the notices and `GET /changes` of ADR 0023 were built, with Redis or Valkey for several processes; `/site` keeps nothing of its own. The same read now sends 1 statement, and the same machine answers about 1,400 requests a second with 20 at once, from memory or from Valkey; with nothing kept it is 4 statements and about 700. Lot 9 is done. Next is lot 10.

Races and other cases found on the way are kept in [open cases](../requirements/open-cases.md); each lot reads its rows first.
