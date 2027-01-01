# 0017: Packages, layers and algorithms

- Status: Accepted with ADR 0031 on 2027-01-01. Nothing here is built.
- Date: 2027-01-01
- Decision record: [ADR 0031](../adr/0031-packages-by-responsibility.md). Order of work: [plan 0019](../plans/0019-whole-project-in-lots.md).

## 1. Requirement

The owner, 2027-01-01: "Tiếp tục chọn thêm dsa. Tạo thêm các thư viện, thêm module, mỗi packages/\* làm sao để đúng ý nghĩa, trách nhiệm và các tầng với nhau. Không có class god, hay packages god" (choose more data structures and algorithms; create more libraries and modules; each package true to its meaning and responsibility, with layers between them; no god class, no god package).

Everything past those words is a proposal.

## 2. What is wrong today

Measured on 2027-01-01, without tests.

| Finding                     | Measure                                                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `core` is a god package     | 5,371 of about 12,000 lines: model, queries, writes, permissions, sign-in, schema changes, endpoints and the life cycle     |
| Its folders need each other | `records` and `changes`, `records` and `security`, `records` and `schema`, `schema` and `database`, `services` and `kernel` |
| One function does a lot     | `buildPlan` in `changes/planner.ts`: 527 lines of code, complexity 87                                                       |
| So do others                | `createWriter` 302 lines, `createQueries` 219, `runStep` 153, `buildTable` 140, the `Records` screen 175                    |

No file imports itself through others, so the folders can be taken apart without breaking a knot of code. Most of the circles come from a few things kept in the wrong place:

| Kept in                | What                                | Belongs in                                                  |
| ---------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `records/filter.ts`    | The filter tree                     | The model: everybody uses it, nobody owns it                |
| `changes/requests.ts`  | `condition`, the check of a filter  | The model, beside the filter                                |
| `records/write.ts`     | `problems`, the check of one record | The model: sign-in and schema changes call it too           |
| `security/identity.ts` | Names of system tables, `equals`    | The metadata and the model                                  |
| `kernel/registry.ts`   | Model classes and hooks             | Records; the kernel then knows life cycles and nothing else |
| `kernel/modules.ts`    | The users' model                    | Identity brings its own module                              |

## 3. Layers

A package imports only from layers below its own, never from its own layer or above.

```text
6  apps          api   worker   web
5  composition   kernel                      adapters: adapter-postgres, adapter-redis
4  use cases     identity   endpoints   schema-change   jobs   workflow   files   pages
3  records       records
2  rules         access
1b descriptions  metadata
1a contract      database
1  language      model
0  foundation    structures   flow-control   validation

clients, beside the server:   sdk (validation only)   ui (no package of ours)
```

Adapters implement contracts, so they may import 0 to 1b and no use case. Only an app imports an adapter.

## 4. Packages

Each answers one question. One that needs "and" in the answer is two packages.

### 4.1 Taken out of `core`

| Package         | Answers                                             | Holds                                                                      | Must not                        |
| --------------- | --------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------- |
| `model`         | What are a table, a field, a relation and a filter? | Types, filter tree, names, checks of a record, neutral errors              | Read a database, know a caller  |
| `database`      | What do we ask of any database?                     | The adapter interface, capabilities, and the tests every adapter must pass | Hold SQL                        |
| `metadata`      | How is a description read and remembered?           | `bootstrap.json`, records to definitions, the cache                        | Change a description            |
| `access`        | May this caller do this?                            | Caller, grant, the check of permissions                                    | Read or write records of a user |
| `records`       | How are records read and written?                   | Queries, writes, hooks, the registry of model classes                      | Know about sign-in or HTTP      |
| `schema-change` | How does a description change safely?               | Requests, plan, apply, history                                             | Write records of a user         |
| `identity`      | Who is calling?                                     | Users, sessions, tokens, passwords                                         | Decide what the caller may do   |
| `endpoints`     | What does an address of the owner's give?           | Endpoints and their methods                                                | Know Express                    |
| `kernel`        | In what order do the parts start and stop?          | Modules, life cycle                                                        | Know any part by name           |

`core` ends empty and goes away. The role service goes to `access`, since a role is a set of permissions.

### 4.2 Foundation

Plan 0019 proposed one `toolkit`. That name accepts anything, so it would become the next god package. It is replaced by two with a boundary:

| Package        | Answers                                                     | Holds                                               | Must not                                            |
| -------------- | ----------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------- |
| `structures`   | How is data arranged and searched in memory?                | Bounded map, graph, order keys                      | Use a clock, chance, I/O, or a word such as "table" |
| `flow-control` | How much runs at once, how often, how long, and when again? | Limiter, token bucket, single flight, waiting times | Know what runs; the clock is given to it            |

Each part has its own entry (`@web-app/structures/graph`), so importing one brings no other. A proposed name from a label belongs to `model`, because it follows the rule of our names.

### 4.3 Added later, with the lot that calls them

| Package         | Answers                                              | Layer | Lot |
| --------------- | ---------------------------------------------------- | ----- | --- |
| `program`       | How does a program start, say it is ready, and stop? | 0     | 8   |
| `gateway`       | Which part answers this address?                     | 5     | 7c  |
| `jobs`          | What must still be done, and who does it?            | 4     | 8   |
| `adapter-redis` | How does Redis keep a cache and carry a notice?      | 5     | 9   |
| `workflow`      | What happens after what?                             | 4     | 10  |
| `outgoing`      | How is another server called safely?                 | 0     | 10  |
| `runner`        | How does code people wrote run without harm?         | 0     | 11  |
| `files`         | Where is a file and who may have it?                 | 4     | 12  |
| `pages`         | What is a page made of?                              | 4     | 14  |
| `plugin-host`   | How does a part from outside join?                   | 5     | 15  |

Use cases do not import each other. A workflow that waits for a job asks through a contract it declares itself; the app joins the two. Otherwise `workflow` slowly becomes the package that knows all.

## 5. What keeps it so

| Rule                                | Limit                                                                 | Kept by                                               |
| ----------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------- |
| A package imports only lower layers | No exception                                                          | Its `package.json`, and a test that reads all of them |
| No import past the public entry     | No exception                                                          | `exports` in `package.json`                           |
| A function is short                 | 60 lines of code; 100 for a component                                 | Lint                                                  |
| A function takes few paths          | Complexity 15                                                         | Lint                                                  |
| A class has one reason to change    | About 7 public methods and 5 dependencies; above that it is discussed | Review: a number cannot tell                          |
| A package has a caller              | It is made in the change that first uses it                           | Review                                                |

The functions above the limits today are listed by name in the lint settings. The list may only get shorter.

### 5.1 The god functions

| Now             | Becomes                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `buildPlan`     | A `Draft` (the schema as it will be at this point of the plan) and one planner per kind of change, chosen by a table of kinds |
| `runStep`       | One applier beside each planner, so a new kind of change is one new file and one line in the table                            |
| `createWriter`  | Check, nest, write, and refuse a conflict, as four parts; the writer only orders them                                         |
| `createQueries` | Read the request, check it against the grant, read relations, shape the answer                                                |
| `buildTable`    | Columns, constraints, relations, each built by itself                                                                         |
| `Records`       | Filter, columns, pages and list as components of their own                                                                    |

## 6. Algorithms and data structures

### 6.1 With a caller today

| Problem                                                       | Choice                                                                           | Where                    | Gain to measure                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------- |
| Modules start after what they need                            | Topological order, already inside the kernel: moved out, used again by workflows | `structures/graph`       | None; one copy instead of several                   |
| Definitions kept in memory                                    | Least recently used map, already inside the cache: moved out                     | `structures/bounded-map` | None; public answers use it next                    |
| A hundred requests miss the same definition and each loads it | Single flight: one loads, the others wait for it                                 | `flow-control`           | Loads after a schema change under parallel requests |
| Five functions walk the filter tree, each its own way         | One fold over the tree, with a case per kind of node                             | `model`                  | A new operator is added in one place                |
| Each kind of change in one long `switch`                      | A table from kind to planner and applier                                         | `schema-change`          | Complexity of 87 falls below 15                     |
| Two people change one record                                  | Three-way comparison per field: as read, theirs, mine                            | `records`, half written  | Changes to different fields both stay               |

### 6.2 With a later lot

| Problem                                                     | Choice                                                                        | Lot |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- | --- |
| Deep pages                                                  | Keyset paging over an index                                                   | 7   |
| Password guessing                                           | Token bucket per address and account, in a bounded map                        | 7   |
| More requests than connections                              | Limiter with a bounded queue, refusing early                                  | 7   |
| Order by hand                                               | Order keys between two neighbours                                             | 6   |
| First N related records of each parent                      | Ranking inside the database                                                   | 6   |
| Search inside words                                         | Trigram index, a capability of the adapter                                    | 6   |
| Retries                                                     | Exponential waiting with a random part                                        | 8   |
| Two workers and one job                                     | Row locks that skip what is taken, oldest first by index                      | 8   |
| The last lines of a long job                                | Ring buffer, so that memory stays the same                                    | 8   |
| Which cached answers a write makes old                      | Every table reached through cascades: breadth-first search over relations     | 9   |
| A table that refers to itself through others, in a snapshot | Strongly connected components: tables first, then the relations of the circle | 16  |
| Is the schema the same as the snapshot?                     | A fingerprint (SHA-256) of a canonical text                                   | 16  |
| Large imports and exports                                   | A stream with back-pressure, in batches of fixed size                         | 12  |
| Threads of comments, categories in categories               | Parent column and a recursive read with a depth limit                         | 13  |
| No two bookings at the same time                            | A rule on overlapping ranges in the database, a capability                    | 13  |
| A hot list, as of news or posts                             | A stored score that falls with age, in an index                               | 15  |
| A feed from several tables                                  | Merge of sorted lists, reading only the heads                                 | 15  |
| Unique viewers in large numbers                             | HyperLogLog, when exact counting is measured as too slow                      | 15  |

### 6.3 Not chosen

| Structure                                  | Why                                                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Our own B-tree, search index or heap queue | The database has them on disk, shared by every instance and safe in a crash                    |
| Bloom filter                               | It saves reads of a slow store; our lookups are by primary key                                 |
| Trie for addresses or names                | A `Map` answers whole names at once; nothing searches by prefix in memory                      |
| Merging edited text (CRDT)                 | Only for several people writing in one text together. Nobody asked, and it changes the storage |

A structure enters with its caller and a measurement. Where the gain is clearer code and not speed, the table above says so.

## 7. Order of the change

Behaviour, API and database stay the same in every step. No migration.

| Step | What                                                                                | Proof                                              |
| ---- | ----------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1    | Move the misplaced parts of section 2 inside `core`; add the layer test for folders | No circle left; existing tests unchanged           |
| 2    | Split `buildPlan` and `runStep`                                                     | Limits of section 5 hold; existing tests unchanged |
| 3    | Split `createWriter`, `createQueries`, `buildTable`                                 | The same                                           |
| 4    | `structures` and `flow-control` with the callers of 6.1                             | Tests of each part; loads counted before and after |
| 5    | Lift the folders into packages, lowest layer first, one pull request each           | Every importer builds; `core` is gone at the end   |

Steps 1 to 3 remove the god code. Step 5 makes the boundary hard. Doing 5 first would only spread the knots over several packages.

## 8. Cost and risks

- Nine packages in place of one bring nine manifests, TypeScript settings and build steps. The build is timed before and after step 5; when it gets clearly slower, project references of TypeScript are the answer, not fewer boundaries.
- Steps 1 to 5 show the owner nothing new. They come before lots 3 to 6 because those change the planner and the writer: afterwards every change is made twice.
- Moving code hides a change of behaviour. A pull request that moves changes nothing else.
- ADR 0005 names `core` as the home of the adapter interface, and `CLAUDE.md` describes `core`. Both change with step 5, and `CLAUDE.md` needs the owner's approval.

## 9. Test ideas

- The layer test fails for a package that imports its own layer, and for one that is in no layer.
- Graph: an empty one, one with a circle (the circle is named), equal inputs give equal order.
- Bounded map: the one unused longest leaves; reading counts as use.
- Single flight: 100 callers, one load; a failed load is not remembered.
- Token bucket: with a clock that is given, and one that goes backwards.
