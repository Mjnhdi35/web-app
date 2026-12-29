# Plan: the kernel and model classes

- Status: Approved by the owner on 2026-12-29.
- Design: [0006](../design/0006-kernel.md), [ADR 0015](../adr/0015-kernel.md)

| Step  | Content                                                        | Done when                                                                                                | State |
| ----- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----- |
| K1    | `Kernel`, `Module`, the `database` and `models` modules        | Start order is tested; the API refuses a database that is away or lags; no existing assertion is changed | Built |
| K2    | `register`, `Registry`, `ModelService`, `UsersModel`           | All tests pass unchanged                                                                                 | Built |
| K3    | Hooks per table, `min` and `max`                               | A hook can refuse and can change a write                                                                 | Next  |
| K4    | Endpoints ([design 0005](../design/0005-dynamic-endpoints.md)) | ADR 0014 accepted first                                                                                  | Later |
| K5-K7 | History, GraphQL, interface                                    | Each designed first                                                                                      | Later |

`UsersModel` holds the users and their tokens; sessions stay in `AuthService`.

Since K1 the built API needs a database: `smoke` uses the development database of Docker Compose, migrated beforehand with `db:migrate`.
