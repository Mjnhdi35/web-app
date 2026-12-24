# Plan: roadmap to v1 and beyond

Approved on 2026-12-24. Only phase 0 is approved for work; each later phase needs its own approval.

## Principles

1. Data is never dropped silently. A destructive change is previewed, then confirmed (ADR 0003).
2. Access is denied by default. System tables are not exposed through the content data API.
3. An owner can export all of their data and schema.
4. Several API instances can run against one database.
5. A self-host installation starts from one Docker Compose file.
6. The future frontend uses only the public API and never reads the database directly.

## Phases

| #   | Phase                                                   | Done when                                                       |
| --- | ------------------------------------------------------- | --------------------------------------------------------------- |
| 0   | Research and requirements                               | Functional and non-functional requirements and use cases agreed |
| 1   | System model design (ADR 0008)                          | Accepted tables, change flow and execution flow                 |
| 2   | Adapter contract, PostgreSQL, migrations (ADR 0005)     | The system tables can be created in an empty database           |
| 3   | System table evaluation                                 | The definition use cases are tests against a real PostgreSQL    |
| 4   | Schema plan and apply                                   | Collections and fields change safely                            |
| 5   | Query and write engine                                  | The data use cases pass through the core                        |
| 6   | Users, authentication, permissions (ADR 0006)           | A call without permission is refused                            |
| 7   | REST API for data and administration                    | The API is enough to build the frontend on                      |
| 8   | Schema snapshots                                        | A schema moves between environments by command                  |
| 9   | Backend release (ADR 0004 license, ADR 0007 operations) | Someone outside the project can install it from the README      |
| 10  | Admin frontend                                          | Administration works through the public API                     |
| 11  | Cloud service                                           | Several customers, with backup and upgrades                     |

If phase 3 shows a design fault, the work returns to phase 1.

No endpoint reads or writes data before phase 6 is done; earlier phases are checked by tests.

## Working method

Each phase is a few small pull requests, one short branch each. Behaviour is written test first. A new dependency needs the owner's approval.
