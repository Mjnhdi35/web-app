# Plan: one address, many applications, many processes

- Status: Approved by the owner on 2027-01-01, with plan 0019. Section 8 is still asked when each lot starts
- Date: 2027-01-01
- Fits into [plan 0019](0019-whole-project-in-lots.md) as lots 7b, 7c, 13b and the first part of 16. Packages follow [design 0017](../design/0017-packages-and-layers.md).

## 1. Requirement

The owner, 2027-01-01: "Tiếp tục lên tiếp plan, vì có thể ta dùng proxy đi xuyên be qua fe và vòng về be. Giống directus làm endpoint nhiều ứng dụng ngoài ra có thể deploy riêng từng phần cũng sẽ ổn. Hoặc deploy dùng pm2 làm nhiều process. Dù là monorepo nên nhiều thứ khác nhau" (keep planning: a proxy may go through the backend to the frontend and round to the backend; endpoints serve many applications, as in Directus; each part may also be deployed by itself; or run as many processes with pm2; one repository, yet many different things).

How I read it, to be corrected:

1. One address can serve everything. The backend passes page requests on to the frontend, and the frontend asks the backend for data.
2. One backend serves many applications: the admin, websites, a mobile app, partners.
3. The same code runs as one program, as many processes on one machine, or as parts on several machines. Only settings differ.

The rest is a proposal.

## 2. What stands in the way today

Read from the code; nothing was run.

| Finding                                                                                                                                                 | Effect                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `/users`, `/roles` and `/endpoints` are pages in `web` and data in `api`; `/api/...` is the admin's own way in `web` and the owner's endpoints in `api` | Behind one address nobody can tell which one is meant                        |
| `/health` says "ok" without asking the database                                                                                                         | A manager sends requests to a process that cannot answer them                |
| No setting for the size of the connection pool                                                                                                          | Every process opens its own, and together they can pass the database's limit |
| `CORS_ORIGINS` is the only list of applications                                                                                                         | A new application needs a restart, and nobody sees which ones exist          |
| `/site` keeps answers in the memory of its own process                                                                                                  | Two processes can show different content for about a minute                  |

Good already: definitions are checked against the database at most every 2 seconds, migrations wait for each other under a lock, the sign-in lock is stored in the database, and the API ends its requests on `SIGINT` and `SIGTERM`.

## 3. One address

### 3.1 The way of a request

```text
browser ──> gateway ──/admin, pages──> web ──(internal address)──> api ──> database
                │                                                   ▲
                └────────/api, /system, /health─────────────────────┘
```

`web` always calls the **internal** address of the API, never the public one. So a request goes round once and cannot go in a circle.

### 3.2 Who owns which path

| Path                | Goes to | Holds                                                          | Today                                  |
| ------------------- | ------- | -------------------------------------------------------------- | -------------------------------------- |
| `/api/*`            | `api`   | The owner's endpoints, for any application                     | The same                               |
| `/system/*`         | `api`   | Management: data, schema, users, roles, tokens, sign-in        | `/data`, `/schema`, `/users` and so on |
| `/health`, `/ready` | `api`   | State of the process                                           | `/health`                              |
| `/admin/*`          | `web`   | The admin, its sign-in and its way to the API (`/admin/api/*`) | `/`, `/model`, `/users`, `/api/*`      |
| Anything else       | `web`   | Public pages                                                   | `/site`                                |

This changes addresses for callers. It is cheap now, because nothing is released, and expensive later.

### 3.3 The gateway

A package, `gateway`, answers one question: which part answers this address? It holds the table above and passes requests on. It can run in two places:

| Place                 | For                                     | How                                                               |
| --------------------- | --------------------------------------- | ----------------------------------------------------------------- |
| Inside `api`          | One machine, one address, little setup  | `WEB_URL` is set; without it the API serves only itself, as today |
| A web server in front | Several machines, certificates, traffic | Caddy or nginx with the same table, written in the documentation  |

Rules of the gateway:

- Targets come from settings only. If an administrator could type one, the server could be sent to private addresses.
- It removes `X-Forwarded-*` headers sent by a stranger and writes its own. Only a listed proxy is believed.
- It counts passes in a header and refuses the second one with 508, in case a setting does make a circle.
- It passes streams and WebSockets on without collecting them, and ends with the time limits of lot 7.
- The admin and public pages people wrote must not share an origin: a script in a page could act with the rights of a signed-in admin. So the table can also be chosen by host name, and lot 14 requires it.

## 4. Many applications

An application is a description, like everything else: `sys_apps`, edited in the admin.

| Field     | Meaning                                                  |
| --------- | -------------------------------------------------------- |
| Name      | "Website", "Mobile app", "Partner X"                     |
| Origins   | Web addresses allowed to read answers in a browser       |
| Endpoints | Which of the owner's endpoints it may call               |
| Key       | For a server-side application; shown once, stored hashed |
| Limit     | Calls per minute                                         |
| State     | On or off, at once and without a restart                 |

- An application narrows, it never adds: a person still needs the permission. A key inside a website or a mobile app is not a secret, because anybody can read it there.
- `CORS_ORIGINS` stays for the first start.
- The screen shows calls and refusals per application, which is what a paid plan is later counted by.

## 5. Ways to run the same code

Four programs: `api`, `web`, `worker` (lot 8) and the migration command. Each is built by itself, and `pnpm deploy` can make a folder with only what one of them needs.

| Way                      | Processes                                                   | For                           |
| ------------------------ | ----------------------------------------------------------- | ----------------------------- |
| A. One command           | One of each, one address                                    | Trying it out, a small site   |
| B. Process manager (pm2) | `api` in several, `web` in one or more, `worker` in several | One server with several cores |
| C. Apart                 | `web` on one host, `api` on another, `worker` on a third    | Different loads and teams     |
| D. Containers            | One image per program, or one image and a different command | Cloud, one customer each      |

### 5.1 What every program promises

These promises and not pm2 make the four ways possible. They live in a package `program`, made when `worker` becomes the second program that needs it.

| Promise                          | How                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| Keeps nothing that others need   | Shared state is in the database, or in Redis where it may be lost                      |
| Says when it is ready            | `/ready` asks the database; pm2 or a container waits for it                            |
| Stops without cutting requests   | On a signal: no longer ready, end what runs, close, exit. 8 seconds today              |
| Takes settings from outside only | Checked at start; a wrong one stops it with its name and never its value               |
| Limits its connections           | `DATABASE_POOL`, with a warning when processes times pool is near the database's limit |
| Names itself in the log          | Program, version, process                                                              |

### 5.2 State that several processes share

| State                  | Kept in                                                    | Without Redis                                                                        |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Sessions, sign-in lock | Database                                                   | The same                                                                             |
| Definitions            | Memory, checked by version                                 | At most 2 seconds old, as today                                                      |
| Limits of calls        | Redis                                                      | Database for sign-in; per process for the rest, so N processes allow N times as many |
| Live changes           | Bus between processes                                      | `LISTEN/NOTIFY` of PostgreSQL, a capability of the adapter                           |
| Jobs                   | Database, each taken by one worker                         | The same                                                                             |
| Public pages in `web`  | The API's cache from lot 9, instead of a cache per process | Each process keeps its own for a minute                                              |

### 5.3 pm2

- pm2 7.1.4 has the licence **AGPL-3.0**, which is not in our list. It is therefore no dependency and is not shipped: whoever runs the server may install it, and we give an example settings file. What the licence means for the cloud was not examined; the owner decides.
- Its cluster mode shares one port among processes and asks for programs that keep no state, which 5.1 gives.
- It stops a process with `SIGINT`, which we handle. Its waiting time must be longer than our 8 seconds; the setting and its default are to be read when the lot starts.
- The cluster module of Node.js, systemd and containers give the same with 5.1. Nothing in the code knows pm2.

### 5.4 Parts with different versions

Parts deployed separately are never replaced at the same moment.

- Order: back up, migrate, `api`, `worker`, `web`.
- A migration first adds, and removes only one version later. The API answers the previous `web` as well.
- `web` sets the deployment id of Next.js, so an open page of an older version loads again instead of failing. The guard of lot 1 asks first when text is unsaved; that the two work together needs a test.

## 6. Lots

| Lot     | Gives                                                                     | After  | Done when                                                                                                                                    | Undo                                  |
| ------- | ------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **2a**  | Paths without clashes: `/system/*`, `/admin/*`                            | 1      | No path means two things; the SDK and the browser tests use the new ones                                                                     | Revert                                |
| **7b**  | `/ready`, `DATABASE_POOL`, log with process, more than one process tested | 7      | Two API processes on one database: a table made in one is used in the other within 2 seconds; one is stopped under load and no request fails | Revert                                |
| **7c**  | `gateway` inside `api`                                                    | 2a, 7b | Admin, pages and endpoints answer on one port; a circle is refused; a forged forwarding header is ignored                                    | Leave `WEB_URL` unset                 |
| **13b** | `sys_apps`, its screen, limits per application                            | 7c, 13 | An application switched off is refused within 2 seconds, while the others go on                                                              | Revert; the migration drops one table |
| **16a** | The four ways, each with an example and a test that starts it             | 8, 7c  | The same browser test passes on ways A, B and C                                                                                              | Examples only                         |

Lot 2a comes early, before the sidebar of lot 2 fixes the addresses of every screen. Nothing here needs a server: two processes and the gateway run on the owner's machine. A real server waits for lot 16.

## 7. Briefs for senior

### Lot 2a

- `apps/api`: put the management routes under `/system`; `/api/:name`, `/health` and `/openapi.json` stay.
- `apps/web`: move `app/(app)`, `sign-in`, `session` and `api` under `app/admin`; the matcher in `proxy.ts` and the list in `lib/forward.ts` follow.
- `packages/sdk`: one constant for the prefix.
- **Risk:** a page that is no longer covered by the matcher. A test asks every admin page without a session.

### Lot 7b

- `/ready` with a short time limit for the database; `/health` stays as it is.
- A test starts two processes of the built API on one database.
- **Risk:** a readiness check that fails for a moment takes all processes out at once. It fails only after several misses.

### Lot 7c

- `packages/gateway`, mounted by `api` when `WEB_URL` is set. Compare `http-proxy-middleware` (MIT) with the HTTP client of Node.js: headers that must not be passed on, WebSockets and broken connections are easy to get wrong.
- **Risk:** it becomes a second place for rules. It decides where a request goes, never who may do what.

## 8. Needs the owner

| What                                           | When           |
| ---------------------------------------------- | -------------- |
| New addresses, an ADR that changes ADR 0019    | Before lot 2a  |
| A proxy package, if the comparison favours one | Before lot 7c  |
| `sys_apps` and its migration                   | Before lot 13b |
| pm2 as a tool of whoever runs the server       | Before lot 16a |

## 9. Risks

| Risk                                                          | Likelihood | Answer                                                                      |
| ------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------- |
| The gateway is a single point: when it falls, everything does | Medium     | It is optional; way C has none of ours in the path                          |
| Every request through the gateway costs time                  | Certain    | Measured in lot 7c; large files and heavy traffic use a web server in front |
| Splitting before it is needed                                 | High       | Way A stays the default, and the others are settings                        |
| Four ways to run are four ways to break                       | Medium     | One browser test for all; a way without a test is not documented            |

## 10. Not checked

- pm2 and Next.js were read in their documentation on 2027-01-01, not tried.
- Caddy and nginx settings were not written or tried.
- The cost of the gateway and of several processes was not measured.
