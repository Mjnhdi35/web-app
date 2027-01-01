# 0032. Addresses without clashes

- Status: Accepted by the owner on 2027-01-01 ("Tôi muốn bạn làm hết plan của staff", do the whole plan)
- Date: 2027-01-01
- Plan: [0020](../plans/0020-one-address-many-processes.md), lot 2a. Changes the addresses of [0019](0019-frontend.md)

## Context

The owner wants one address to be able to serve the backend, the admin and public pages, and each part to run by itself as well. Today `/users`, `/roles` and `/endpoints` are pages in `web` and data in `api`, and `/api/...` is the admin's own way to the API in `web` and the owner's endpoints in `api`. Behind one address nobody can tell which is meant.

## Decision

| Path                                 | Served by | Holds                                                             |
| ------------------------------------ | --------- | ----------------------------------------------------------------- |
| `/api/*`                             | `api`     | The owner's endpoints, unchanged                                  |
| `/system/*`                          | `api`     | `data`, `schema`, `users`, `roles`, `tokens`, `endpoints`, `auth` |
| `/health`, `/ready`, `/openapi.json` | `api`     | State of the process and the description of the endpoints         |
| `/admin/*`                           | `web`     | The admin, its sign-in, its session and its way to the API        |
| Anything else                        | `web`     | Public pages                                                      |

- The old addresses are not kept: nothing is released.
- The SDK holds the prefix in one constant, so its callers do not change.
- Every page under `/admin` except signing in asks for a session, so a new page is guarded without being listed.

## Not chosen

- A host name for each part: it needs a domain and certificates before anything can be tried. It stays possible, and lot 14 requires it for pages people write.
- Keeping the addresses and letting the gateway guess from the `Accept` header: the same address would mean two things.

## Consequences

- Scripts that call `/data` or `/schema` have to be changed once.
- The session cookie stays on `Path=/`, which `__Host-` requires, so public pages on the same host are sent it too. They do not read it.
