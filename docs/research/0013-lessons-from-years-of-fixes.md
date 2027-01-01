# 0013: What years of fixes in comparable systems teach us

- Date: 2027-01-01
- Question: which faults did Strapi, Directus and similar systems meet over years of operation, why, and what must we build differently?
- Serves: the order and the acceptance criteria of [plan 0018](../plans/0018-admin-build-flow.md).
- Builds on [0009](0009-comparable-systems.md) (how they work) and [0011](0011-schema-change-data-loss.md) (schema changes that lose data), which are not repeated here.

The owner's request: "họ có nhiều năm vận hành, nhiều năm sửa lỗi. Bạn hãy tìm kỹ hơn và viết tài liệu để ta rút kinh nghiệm và phát triển dựa trên các case study của họ" (they have years of operation and of fixing; search more thoroughly and write a document so that we learn from their case studies and build on them).

## 1. What was read, and how far to trust it

| Source                                                                                                                                                                                                                                                                                                                                                                                                                                                | Amount                                                         | How it was read                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Release notes of [Directus](https://github.com/directus/directus/releases), [Strapi](https://github.com/strapi/strapi/releases), [Payload](https://github.com/payloadcms/payload/releases)                                                                                                                                                                                                                                                            | 1,541 releases, 2015 to 2026, 10,934 lines that describe a fix | Counted by keyword; about 1,000 lines read                                                |
| Security advisories of [Directus](https://github.com/directus/directus/security/advisories), [Strapi](https://github.com/strapi/strapi/security/advisories), [Payload](https://github.com/payloadcms/payload/security/advisories), [NocoDB](https://github.com/nocodb/nocodb/security/advisories), [PocketBase](https://github.com/pocketbase/pocketbase/security/advisories), [Hasura](https://github.com/hasura/graphql-engine/security/advisories) | 343, of them 144 high or critical                              | All titles; the descriptions of about 25                                                  |
| Issues of Strapi, Directus, Payload                                                                                                                                                                                                                                                                                                                                                                                                                   | About 1,000                                                    | Titles; the start of about 50 descriptions; part of the discussion of 24                  |
| Strapi's five public rounds of "what are your main pain points"                                                                                                                                                                                                                                                                                                                                                                                       | 296 comments by users, 2021 to 2025                            | Counted by keyword; the 26 with the most votes read                                       |
| Our own API                                                                                                                                                                                                                                                                                                                                                                                                                                           | About 100 requests on a temporary database, 2027-01-01         | Run. Marked **tried**. Anything from reading our code is marked **read**, and was not run |

An issue is what its author reports. "Cause" below is given only where the advisory, a maintainer or a reproduction in the issue states it. A count of fixes measures attention as much as quality: a product with more users gets more reports.

## 2. Where their fixing effort went

Lines of fixes that mention a subject. One line can count under several subjects.

| Subject                               | Directus | Strapi | Payload |
| ------------------------------------- | -------: | -----: | ------: |
| Forms, lists and editing screens      |      515 |    220 |   1,011 |
| Filters, search, sorting, paging      |      312 |    143 |     513 |
| Relations                             |      234 |    162 |     380 |
| Dates, numbers, types                 |      214 |    205 |     452 |
| Files and storage                     |      200 |    249 |     589 |
| Permissions and access                |      166 |    129 |     107 |
| Schema, migration, snapshot           |      121 |     93 |     312 |
| Extensions and plugins                |      117 |    498 |     480 |
| Sign-in, sessions, tokens             |      106 |     90 |     255 |
| Translations                          |       89 |    152 |     413 |
| Flows, jobs, hooks, webhooks          |       81 |     44 |     231 |
| Drafts, versions, publishing          |       79 |    123 |     488 |
| Lost values or records, named as such |       28 |      7 |      33 |

**Inference.** The editing screen costs more than any part of the server, and relations, filters and types follow. Work on a screen is not the easy half of a slice.

Advisories by kind, sorted by their titles, so approximate:

| Kind                                     | Total | High or critical |
| ---------------------------------------- | ----: | ---------------: |
| Permission bypassed or hidden data shown |    94 |               40 |
| Sign-in, sessions, tokens, accounts      |    65 |               19 |
| Injection and code execution             |    51 |               29 |
| Internal requests, redirects, paths      |    42 |               13 |
| Script in the browser                    |    30 |               17 |
| Server made unavailable                  |    24 |               10 |
| Files                                    |    23 |               15 |
| Other                                    |    14 |                1 |

## 3. Case studies

Each has what happened, the cause where known, the lesson, and where we stand.

### A. Losing data

**A1. A bulk action acted on more than the screen showed.** Payload, 2026: the list was filtered, the dialog said 3 records, and "select all" deleted records of every tenant. The screen did not pass its filter to the action ([16325](https://github.com/payloadcms/payload/issues/16325)).

- Lesson: a bulk action sends the same filter the count came from, plus the expected number; the server refuses when the number differs.
- Ours: the admin has no "select all across pages". The API takes `{filter}` and no expected number (**read**). Needed before the first bulk action.

**A2. A bulk delete answered success and left records behind.** Payload, 2026: every item was started at once over shared transaction state; the answer listed ids that were still there ([16075](https://github.com/payloadcms/payload/issues/16075)).

- Lesson: one statement for one bulk write, and answer with what the database returned.
- Ours: this is what the adapter does; ids come from `returning` (**read**).

**A3. Two editors, one record.** Strapi users overwrote each other and a community plugin adds [record locking](https://market.strapi.io/plugins/@notum-cz-strapi-plugin-record-locking). Payload's admin sometimes opened an outdated version, which editors then saved over the newer one ([14217](https://github.com/payloadcms/payload/issues/14217)). Payload also had to fix a "stale data" dialog that appeared after the user's own save ([15933](https://github.com/payloadcms/payload/pull/15933)).

- Lesson: detect it on the server with a version sent back by the form. Locks in the screen do not cover the API, other tabs or cached pages.
- Ours: **missing (tried)**. The later save wins without a word. Our form sends only changed fields, which limits the loss to the same field (**read**).

**A4. Saving part of a record wiped the rest.** Strapi 5 cleared fields shared by all languages when one language was saved without them ([21594](https://github.com/strapi/strapi/issues/21594)); Payload lost other languages inside lists ([12536](https://github.com/payloadcms/payload/issues/12536)) and set a field to null when the user could not see it ([11543](https://github.com/payloadcms/payload/issues/11543)).

- Lesson: absent means "unchanged", always. A form never sends a field it could not show.
- Ours: an update changes only the fields given (**read**). Keep this as a rule for nested lists and translations.

**A5. Relations that vanish or multiply.** The most persistent class in all three products.

- Strapi: the link is gone after unpublish and publish, while the admin still shows it ([24779](https://github.com/strapi/strapi/issues/24779), [23460](https://github.com/strapi/strapi/issues/23460)); links to records that no longer exist ([23858](https://github.com/strapi/strapi/issues/23858)).
- Directus: batch editing adds the same link again ([15034](https://github.com/directus/directus/issues/15034)); sorting duplicates items ([3721](https://github.com/directus/directus/issues/3721)); links disappear after the model is edited ([13936](https://github.com/directus/directus/issues/13936)); "save as copy" drops relations ([9991](https://github.com/directus/directus/issues/9991)).
- Lesson: the database must make the wrong state impossible. A junction has two required foreign keys and a unique pair. The screen sends "add" and "remove", never the whole list, and adding twice changes nothing. Draft and published must not be two rows that each own links.
- Ours: real foreign keys with `restrict`, `cascade` or `set_null`. Nothing makes the pair of a junction unique unless the admin adds it, and links cannot be edited on a record's form yet (**read**).

**A6. A refused save that looked like a saved one.** Payload: after a failed publish the "save draft" button was disabled, so people left and lost their work ([17517](https://github.com/payloadcms/payload/issues/17517)). Strapi: renewing the session reloaded the page and dropped what was typed ([22519](https://github.com/strapi/strapi/issues/22519)). Directus: no question before closing a drawer with changes ([24814](https://github.com/directus/directus/issues/24814)).

- Lesson: typed text survives a refused save, an expired session, going back and closing the tab.
- Ours: **missing (read)**. An answer of 401 sends the browser to `/sign-in` at once and the form is lost (`apps/web/lib/client.ts`), and nothing warns about unsaved changes.

**A7. An old answer overwrote newer typing.** Payload checks the form on the server while the user types; a slow answer replaced newer input, and a block edit that was visible was missing from the saved record ([18425](https://github.com/payloadcms/payload/issues/18425)). The same design sent a request per key press and raised a hosting bill ([13753](https://github.com/payloadcms/payload/issues/13753)).

- Lesson: check in the browser with the rules of the server, and let an answer change only what was not touched since it was asked for.
- Ours: the rules come from `packages/validation` and run in the browser. Keep it so, above all for conditional fields.

**A8. Turning on a feature hid existing records.** Enabling draft and publish in Strapi made entries disappear from the admin ([21269](https://github.com/strapi/strapi/issues/21269)); disabling it deleted the drafts, in one report among tens of thousands of records ([19141](https://github.com/strapi/strapi/issues/19141)).

- Lesson: switching a table option is a schema change. It states what happens to existing records and goes through preview and confirmation.
- Ours: the option does not exist yet. Rule for when drafts are built.

**A9. Someone else's tables.** Strapi removed tables it had not made ([13732](https://github.com/strapi/strapi/issues/13732)). Directus deletes the real table when its "database only" entry is deleted, and calls that intended ([24411](https://github.com/directus/directus/issues/24411)). A Directus snapshot dropped a filled table because a change of one property was read as "table deleted", and answered 204 ([27877](https://github.com/directus/directus/issues/27877)).

- Lesson: never drop what we did not make, and never derive a drop from something missing or unknown.
- Ours: only changes asked for by name drop anything, after confirmation ([0011](0011-schema-change-data-loss.md)). Condition for ADR 0028: a snapshot that would drop a table is refused unless the drop is confirmed by name.

**A10. Data kept in the wrong place.** NocoDB users lost everything when a container ran without a volume and fell back to SQLite inside it ([forum, diagnosis by another user](https://community.nocodb.com/t/lost-entire-nocodb-database-unexpectedly/1752)).

- Lesson: no silent fallback for storage.
- Ours: `DATABASE_URL` is required. Apply the same to files: refuse to start rather than use a temporary folder.

### B. Showing data to the wrong person

**B1. Asking about a hidden value instead of reading it.** The most repeated flaw of all. Strapi, critical, no sign-in needed: a filter across a relation reached private fields of administrators ([CVE-2026-27886](https://github.com/strapi/strapi/security/advisories/GHSA-rjg2-95x7-8qmx)). Directus: through search, aggregates, alias, grouping, and update or delete by filter. Payload: through sorting and through copies. NocoDB: through shared views.

- Lesson: every clause that names a field passes one check, and every new way to read (search, export, copy, history, notification, live update, event log) is a new way around it.
- Ours: **held (tried)** for filter, sort, contains, relation filter, include, update and delete by filter. The design has one place that narrows a table to what the caller sees. Every future feature in the list above needs the same tests.

**B2. The check and the action looked at different things.** WordPress 4.7: the id came from the address for one and from the query for the other, and text such as `456ABC` passed the check and was then turned into 456. Anyone could edit any post ([Sucuri](https://blog.sucuri.net/2017/02/content-injection-vulnerability-wordpress-rest-api.html)).

- Lesson: convert input once, at the edge, and refuse what does not fit exactly.
- Ours: ids are parsed once and strictly (**read**); the check and the write run in one transaction.

**B3. Rules that add up to more than each of them.** Directus: two policies, one for some records and one for some fields, together allowed all those fields on all those records ([CVE-2025-27089](https://github.com/directus/directus/security/advisories)). An empty list in a filter counted as "allowed" (CVE-2024-39701).

- Lesson: join whole rules, never their parts; an empty or unknown value means refused.
- Ours: one role per user, so nothing is joined, and an empty `in` is refused (**tried**). If a user may ever have several roles, this is the first test.

**B4. Rights that outlived what they were for.** Directus kept the permission of a deleted field, and a new field with that name inherited it (CVE-2025-64746).

- Ours: **held (tried)**. Grants name the field's id.

**B5. Work done before permission was checked.** Directus cleared links and then refused the delete (GHSA-p623-wgx3-wxp8).

- Ours: check and write share one transaction, so a refusal undoes everything (**read**). Work outside the database, such as a mail or a file, must wait until the commit.

**B6. Answers that reveal what exists.** Directus answered differently for "forbidden" and "does not exist" (CVE-2025-64749).

- Ours: **missing (tried)**: 403 for a forbidden table, 404 for an unknown one.

**B7. Shared caches.** Directus kept one cached answer for callers with different rights (CVE-2026-61836). After a snapshot, old permissions stayed in a cache and every request was refused ([17117](https://github.com/directus/directus/issues/17117)).

- Lesson for slice 6: cache definitions, not answers. If answers are ever cached, the key holds everything that decides the rights.

### C. Sign-in

| Case                                                                                                                                                                                             | Ours                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Anyone who knows an address can lock its owner out (Payload CVE-2026-105866)                                                                                                                     | **Same fault (tried)**: after 10 wrong passwords the right one is refused for 15 minutes  |
| A changed password leaves old sessions open (Strapi CVE-2026-22706)                                                                                                                              | Held (tried)                                                                              |
| A disabled user stays signed in (Directus CVE-2025-30351)                                                                                                                                        | Held (tried)                                                                              |
| The time of an answer shows whether the address exists (Directus CVE-2026-26185)                                                                                                                 | No clear difference: 240 ms and 233 ms, 6 attempts each (tried)                           |
| Two first visitors both become administrator (NocoDB GHSA-324h-45f6-8wv4, Strapi [26494](https://github.com/strapi/strapi/issues/26494))                                                         | No such page yet. When built: a setup secret, and the check and the insert under one lock |
| Forwarded headers are believed without a proxy (NocoDB GHSA-2rm5-wf7w-8j57); an `x-forwarded-host` header switched off protections (Strapi [2969](https://github.com/strapi/strapi/issues/2969)) | Not used. Needed with a limit per address: proxy trust is a setting, off by default       |
| Users suspended while Redis was down (Directus [20958](https://github.com/directus/directus/pull/20958))                                                                                         | The lock is in the database. Slice 6: Redis being away never changes who may sign in      |
| Several tabs renewing one session at the same time (Directus [22360](https://github.com/directus/directus/issues/22360))                                                                         | Sessions are not renewed by exchange. Avoid adding that                                   |

### D. Values and queries

| Case                                                                                                                                                                                                                             | Lesson                                                              | Ours                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A date shows the day before (Directus [7383](https://github.com/directus/directus/issues/7383), 70 comments)                                                                                                                     | A date has no time zone; never pass it through a moment in time     | API held with the server in UTC+7 (tried). Screen not tried in several zones                                                                          |
| Decimal comma and point confused (Directus [24803](https://github.com/directus/directus/issues/24803))                                                                                                                           | Show money as the user reads it, send one fixed form                | Values travel as text and keep their digits (tried). **Extra decimals are rounded silently**: `1.23456789` became `1.2346` (tried)                    |
| Counting is wrong when filtering across relations (Strapi [7631](https://github.com/strapi/strapi/issues/7631), 77 comments; Directus [27926](https://github.com/directus/directus/pull/27926))                                  | Filter relations with "exists", not by joining                      | Built that way; the count is in the same read as the page (read)                                                                                      |
| Rows repeat when sorting by a relation (Strapi [11892](https://github.com/strapi/strapi/issues/11892)), or across pages when the order is not unique (Payload [13920](https://github.com/payloadcms/payload/pull/13920))         | End every order with the id                                         | Done (read). Sorting by a related field is not offered                                                                                                |
| Conditions on related records: "has one record with both" or "has one of each" ([18863](https://github.com/directus/directus/issues/18863))                                                                                      | The filter must be able to say both                                 | Both can be written: two `related` parts, or one with `and` (read)                                                                                    |
| Many related records exhaust memory (Directus [6184](https://github.com/directus/directus/issues/6184))                                                                                                                          | Limit per parent, in the database                                   | We refuse above 1,000 related records **for the whole page**, so a page of 100 posts with 11 comments each fails (read). A limit per parent is needed |
| Names too long for the database (Strapi [13117](https://github.com/strapi/strapi/issues/13117), Payload [5973](https://github.com/payloadcms/payload/issues/5973))                                                               | Derived names come from ids, not from names                         | Done; a 63-letter table name works (tried)                                                                                                            |
| A unique field inside a repeated part clashes with itself (Strapi [12541](https://github.com/strapi/strapi/issues/12541)); a composite unique read as single (Directus [9217](https://github.com/directus/directus/issues/9217)) | "Unique" needs "within what"                                        | Constraints over several columns exist. The form should ask "within"                                                                                  |
| A new item has no order number (Directus [11430](https://github.com/directus/directus/issues/11430))                                                                                                                             | The server numbers the order, also for records made through the API | No manual order yet                                                                                                                                   |

### E. Running it

**E1. Two instances starting together ran one migration twice.** Strapi, 2026: a second draft row for each published record, reported on MySQL and again on PostgreSQL ([27567](https://github.com/strapi/strapi/issues/27567)). Ours: held by a lock and one transaction (**read**).

**E2. Scheduled work ran once per instance.** Both products ([Directus 15052](https://github.com/directus/directus/issues/15052), [Strapi 15634](https://github.com/strapi/strapi/issues/15634)). Payload had to fix a schedule that stopped for good after one error ([16219](https://github.com/payloadcms/payload/pull/16219)) and two workers taking one job ([16043](https://github.com/payloadcms/payload/issues/16043)). Lesson for slice 6: a job is a row in the database that one worker takes with a lock; each has an id so that repeating it is harmless; a failure is recorded and the next run still happens.

**E3. A major upgrade that lost data.** Strapi 4 to 5: the migration failed ([21607](https://github.com/strapi/strapi/issues/21607)), took unusably long on 1.1 million rows ([26399](https://github.com/strapi/strapi/issues/26399)), and a first repair lost component relations and was withdrawn ([24951](https://github.com/strapi/strapi/issues/24951)). Lesson: test every migration on an old, large and untidy database; write one statement for many rows rather than a loop; never change the storage model and the product in one release. Ours: migrations are tested on small data only.

**E4. Not enough connections.** "Timeout acquiring a connection", 93 comments ([11860](https://github.com/strapi/strapi/issues/11860)); Payload held one connection for ever ([11727](https://github.com/payloadcms/payload/issues/11727)). Lesson: no second connection inside a transaction, a limit on statement time, and an error that says what is wrong. Ours: definitions are read before the transaction (read); 300 simultaneous reads passed, slowest 1.5 s (tried). **Missing (read)**: no statement limit, pool size or wait time is set.

**E5. Memory that only grows.** Uploads and image work in Strapi ([25199](https://github.com/strapi/strapi/issues/25199), [14417](https://github.com/strapi/strapi/issues/14417)); cancelled downloads in Directus that used up the storage connections. Lesson for files: stream, limit, and release on cancel; do image work outside the process that answers requests.

**E6. History that fills the database.** Directus added limits on the age of activity, revisions and flow logs years later ([23166](https://github.com/directus/directus/issues/23166)). Lesson: whatever grows with every write gets an age limit on the day it is built.

**E7. Starting before the database is ready** ([20542](https://github.com/directus/directus/issues/20542)). Ours: the API exits and leaves the retry to the process manager (read).

### F. Extensions, flows and files

These do not exist here yet, so the cases are conditions for slices 7 to 10.

- **Plugins are where the holes are.** Patchstack counted 11,334 new WordPress vulnerabilities in 2025: 91% in plugins, 9% in themes, 6 in the core; 46% had no fix when published ([report](https://patchstack.com/whitepaper/state-of-wordpress-security-in-2026/)). Trusted plugins also turned hostile: after a [sale of about 30 plugins](https://thenextweb.com/news/wordpress-plugins-backdoor-supply-chain-essential-plugin-flippa-2), and through a [vendor's own update channel](https://www.wordfence.com/blog/2026/06/psa-supply-chain-compromise-targets-shapedplugin-backdoored-pro-plugins-distributed-via-official-channels/). Conditions: a plugin lists the rights it needs, runs apart from the core, is pinned to a version, and a change of rights asks the owner again.
- **A flow has no more rights than the person who starts it.** Directus: manual flows could be started without permission.
- **Requests to addresses a user typed** reached internal networks in several products, also by redirect ([28457](https://github.com/directus/directus/pull/28457)). One outgoing client checks the resolved address at every hop.
- **Secrets in logs of flows** (Directus [28486](https://github.com/directus/directus/pull/28486)). Hide by where a value came from, not by its key.
- **A file is not its name.** SVG and HTML files ran scripts on the admin's address. Serve user files from another address, with `nosniff`.
- **Import and export** skipped hooks or ran them twice, and left the number sequence behind so that the next insert clashed ([6321](https://github.com/directus/directus/issues/6321)). Decide and state which hooks run, and move the sequence in the same transaction.

### G. What users ask for

Subjects in 296 comments over five years of Strapi's own question ([2021](https://github.com/strapi/strapi/issues/10419), [2022](https://github.com/strapi/strapi/issues/13430), [2023](https://github.com/strapi/strapi/issues/16873), [2024](https://github.com/strapi/strapi/issues/22002), [2025](https://github.com/strapi/strapi/issues/24956)). Counted by keyword, so approximate: types 80, customising the admin 77, media library 54, relations 51, moving work between environments 50, components 46, documentation 26, upgrades 25, slow admin 24.

Among the most voted, in our words:

1. Typed code (52 and 51 votes).
2. Upgrades, small ones included, that do not break things (48 votes in 2023, 29 in 2025).
3. Folders for files (48).
4. Fields that show or hide by the value of another (48).
5. Ordering of relations and files by hand (43).
6. Access rules such as "only the owner" without code for each route (31). Our row filters already do this.
7. Publishing a group of changes together (30).
8. Grouping tables in the menu (29).
9. Moving content and schema between environments (28).
10. Choosing a relation from a long list with search (25). Ours asks for an id when the list is long.
11. Required relations (25). Ours has them.

## 4. Twelve rules

Proposed as acceptance criteria. A slice is not done while one that applies to it is open.

1. Absent means unchanged.
2. A bulk action carries the filter and the expected number.
3. A save carries the version it was based on, and a conflict shows both.
4. What was typed survives every failure.
5. The database, not the screen, makes a wrong relation impossible.
6. One place decides what a caller may see, and every new way to read is tested against it.
7. Input is converted once and refused when it does not fit; nothing is rounded, cut or guessed silently.
8. Nothing outside the database happens before the commit.
9. Nothing is dropped because it is missing from a file or unknown.
10. Whatever runs on a schedule runs once across all instances and survives its own failure.
11. Whatever grows with every write has an age limit.
12. Losing Redis or a plugin slows the system down; it never changes who may do what.

## 5. What to do here

Proposal, by harm and by cost. None is decided.

**Faults we have now**

| #   | Fault                                                             | Case | Fix                                                                                                                          |
| --- | ----------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | The later save overwrites the earlier one                         | A3   | A version on each record, sent back by the form; 409 and a screen that shows both values                                     |
| 2   | Typed text is lost when the session ends or the page is left      | A6   | Keep the form, sign in over it, ask before leaving                                                                           |
| 3   | A stranger can lock an account                                    | C    | Limit by address and account together, and slow down instead of refusing the right password. Needs a decision on proxy trust |
| 4   | Decimals are rounded silently                                     | D    | Refuse more decimals than the field has. Also refuse a field with more decimals than digits, which is accepted today (tried) |
| 5   | No limit on statement time, pool size or waiting for a connection | E4   | Settings with safe defaults and a 503 that says so                                                                           |
| 6   | Related records are limited per page, not per parent              | D    | A limit per parent                                                                                                           |
| 7   | 403 and 404 show which tables exist                               | B6   | One answer for both, except to administrators                                                                                |
| 8   | Answers lack `nosniff` and `Cache-Control` (tried)                | F    | Two headers                                                                                                                  |

**Conditions for the slices of plan 0018**

| Slice                            | Take with it                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 and 3, tables and columns      | Errors at the field that caused them; grouping tables in the menu; "unique within"                                                              |
| 4, relations                     | Unique pair in each junction (A5); deletion behaviour chosen in words; manual order numbered by the server                                      |
| 5, entering data                 | Faults 1, 2 and 6; add and remove links (A5); search in long lists; the filter in every bulk action (A1); a date test in several time zones (D) |
| 6, Redis, jobs, threads          | E2, B7, rules 10 and 12                                                                                                                         |
| 7 and 8, steps, workflows, code  | Rights of the starter; one checked outgoing client; no secrets in logs; age limit for logs                                                      |
| 9, public users, files and pages | The whole of C; E5; files on another address; the first administrator under a lock                                                              |
| 10, plugins                      | Listed rights, separate process, pinned version                                                                                                 |
| Drafts and translations, later   | One record with versions, not two rows that own links (A5, A8); rule 1 for each language                                                        |
| Before the first release         | A migration test on old and large data (E3)                                                                                                     |

## 6. Not checked

- The bodies of most issues, and all pull requests. The linked pull requests were seen only as lines in release notes.
- Causes that only source code would show; no competitor's source was opened (`.claude/rules/legal.md`).
- Directus and Strapi forums, Discord and Reddit communities; Appwrite and Supabase, whose advisory lists came back empty; PocketBase beyond its three advisories.
- WordPress beyond the pages linked. The figures of Patchstack come from a tool's summary of its page.
- Operating at the scale of the large platforms the owner named. Discord's account of [storing messages](https://discord.com/blog/how-discord-stores-billions-of-messages) was read in summary: ids sortable by time, and reading by position after an id rather than skipping rows. Our optional UUID v7 ids fit the first; our paging skips rows, which matters when a feed is built.
- Our own faults marked "read" were not reproduced.
