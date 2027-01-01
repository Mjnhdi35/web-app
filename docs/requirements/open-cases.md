# Open cases: what goes wrong in real use

- Status: a list to come back to, not a plan. Opened on 2027-01-01.
- The owner: "Đó là condition race, còn nhiều case kỹ thuật khác, case thực tế khác, nhiều thứ khác nữa. Hãy lưu lại cái này. Sau này ta quay lại sửa thêm." (that is a race condition; there are many more technical and real cases; save this, later we come back and fix more)

How to use it: a lot that touches a part reads its rows first, takes the ones that fit and writes the failing test. A closed row names its commit. New cases are added at the end of their table. What competitors met is in [research 0013](../research/0013-lessons-from-years-of-fixes.md); this list is about our own code.

**Seen** means found by reading our code, not reproduced. **Check** means a suspicion: a test comes first. Lots are those of [plan 0019](../plans/0019-whole-project-in-lots.md); the choice of lot is a proposal.

## Closed

| Case                                                                                      | How                                                                                           | Commit    |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------- |
| Two people change one field of one record                                                 | `expected` with the update, compared in the same statement: 409                               | `c9f4744` |
| The session ends while somebody types                                                     | Sign-in over the page, then the call is repeated                                              | `c9f4744` |
| A link or a closed tab throws away typed text                                             | The page asks first                                                                           | `c9f4744` |
| A record with an id of its own is sent twice                                              | 409, nothing saved; only for tables with `uuid`                                               | `74c3bd2` |
| Two schema changes at once                                                                | One lock for the database; the plan is made again under it                                    | Before    |
| Guesses of a password sent together                                                       | Each attempt is counted before the password is checked                                        | Before    |
| Many requests ask for a definition that is not in memory, or while the schema is changing | One loads and the others wait; a load that began before the change is neither joined nor kept | `545b907` |
| R3: a password is changed, or the user disabled, while somebody signs in                  | The session is written only if both are as they were compared                                 | `16aa744` |
| R4: a token is issued while its user is being disabled                                    | The user is held in the same transaction; a disabled one gets 409                             | `16aa744` |
| R6: two writes meet in a deadlock                                                         | Run again up to four times, then 409                                                          | `16aa744` |
| R9: pages are turned while others add or delete                                           | `after`, paging by the last record                                                            | `16aa744` |
| T1: a query never ends                                                                    | `DATABASE_TIMEOUT`, and five seconds of waiting for a connection: 503                         | `16aa744` |
| T3: the database closes its connections and comes back                                    | Tested: the next calls get new connections                                                    | `16aa744` |

## R. Two things at the same time

| #   | Case                                                                                | State | What happens now                                                                                                                           | Direction                                        | Lot |
| --- | ----------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | --- |
| R1  | Two buyers take the last item                                                       | Seen  | A caller reads the stock and writes the new number; `expected` protects only callers who send it                                           | `increment` and "only if" in one statement       | 6   |
| R2  | "Save" is pressed twice, or a phone repeats a request whose answer was lost         | Done  | A create with the same `Idempotency-Key` within a day answers the ids of the first                                                         | `once.ts`; the record form sends a key           | 7   |
| R5  | Two administrators change the grants of one role                                    | Seen  | The last one wins without a word; whether both at once can clash is to be tested                                                           | `expected`, as for records                       | 13  |
| R7  | A right is taken away while a write is on its way                                   | Seen  | Rights are read before the transaction, so that one write still goes through                                                               | Say so in the documentation, or read them inside | 13  |
| R8  | A column is deleted or renamed while another process still holds the old definition | Done  | The definition is read again and the call tried once more; an unknown field is a 400                                                       | Test in `processes.test.ts`                      | 7b  |
| R10 | A slow answer arrives after a newer one                                             | Check | Lists use React Query, which keeps the newest key; forms were not looked at                                                                | A browser test with a delayed answer             | 6   |
| R11 | The same form is open in two tabs, and one signs out or changes the user            | Done  | Tabs tell each other who signed in; a page of another account stops with a notice                                                          | Test in `frame.test.ts`                          | 2   |
| R12 | A hook or a job runs twice after a crash                                            | Done  | A job keeps its id as the key, and a worker that lost it cannot end it; a hook that calls another server is still not undone by a rollback | Tests in `jobs.test.ts` and `worker.test.ts`     | 8   |
| R13 | Two bookings overlap                                                                | Seen  | Nothing refuses it                                                                                                                         | A rule on ranges in the database                 | 13  |

## T. Technical

| #   | Case                                                                                  | State | What happens now                                                                                            | Direction                                             | Lot |
| --- | ------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | --- |
| T2  | More requests than connections                                                        | Done  | At most 20 wait for each connection of `DATABASE_POOL`; the next is refused with 503                        | `transactions.ts`                                     | 7b  |
| T4  | A schema change on a large table                                                      | Seen  | The table is locked for as long as the rewrite takes, and nobody is told how long                           | Show the size before, a limit on waiting for the lock | 8   |
| T5  | The disk is full or a unique index fails halfway                                      | Check | The transaction is undone; the message to the person was not looked at                                      | A kind of error of its own                            | 16  |
| T6  | Time zones: a `date` in `extra` comes back one day early east of UTC                  | Seen  | Known since commit `8508f5f`                                                                                | Read dates as text in the adapter                     | 4   |
| T7  | Whole numbers above 2^53 in JSON                                                      | Check | How a `bigint` is sent was not checked here                                                                 | Text in answers, tested at the limit                  | 4   |
| T8  | The clocks of two servers differ                                                      | Done  | Automatic times are set by the server that writes                                                           | Stated in `docs/operations.md`                        | 7b  |
| T9  | `expected` on a `json` field                                                          | Seen  | Compared as text                                                                                            | Test objects whose keys are in another order          | 6   |
| T10 | Back in the browser inside the admin throws away typed text                           | Seen  | Not asked: a page cannot hold it up                                                                         | Keep a draft in the tab                               | 6   |
| T11 | A time written by other programs, with microseconds, is the field pages are sorted by | Seen  | Times come back in milliseconds, so paging by the last record may repeat or skip records of one millisecond | Read times whole for the key                          | 7   |

## P. People and daily use

| #   | Case                                                                      | State | What happens now                                                     | Direction                                            | Lot |
| --- | ------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------- | ---------------------------------------------------- | --- |
| P1  | A record is deleted by mistake                                            | Seen  | Gone, with everything that cascades                                  | Show what goes with it; a bin                        | 6   |
| P2  | "Who changed this, and what was it before?"                               | Seen  | Only the history of the schema is kept                               | History of records                                   | 6   |
| P3  | The last administrator loses the role                                     | Seen  | Nothing refuses it; the token of the environment still opens the API | Refuse it, counted in the same transaction           | 13  |
| P4  | A forgotten password                                                      | Seen  | An administrator sets a new one                                      | A link by mail                                       | 13  |
| P5  | A stranger locks somebody out by guessing                                 | Done  | Wrong passwords count for a user and an address together             | ADR 0033; one address may still try many accounts    | 7   |
| P6  | Text pasted from Word or a phone: invisible characters, two forms of "ế"  | Check | Two values that look alike may both be unique                        | One Unicode form when saving                         | 6   |
| P7  | An import of ten thousand rows with one wrong value                       | Seen  | 1,000 records at once, all or none                                   | A file, a report per row                             | 12  |
| P8  | Work without a connection, saved later                                    | Seen  | The save fails and the text stays in the form                        | Ids made on the device, a queue on the device        | 17  |
| P9  | A name that a person wants is taken by the system or differs only in case | Done  | Refused at the input; a taken name comes with a free one             | `suggestName` and the screen of lot 3                | 3   |
| P10 | A required column is added to a table with records                        | Done  | Refused, with the reason                                             | The form asks for a value, which old records get too | 4   |
