# 0006: Fix the open review findings

Status: Approved by the owner on 2026-12-26 ("Sửa theo đề xuất": fix as proposed)

## Goal and scope

Fix the four Medium and Low findings left from the repository review (items 3 to 6). Nothing
else: no new endpoint, no migration, no dependency, no change to `.claude/`.

The work starts from `main` after pull request 12 is merged, on `fix/review-findings`, with one
commit per task. Each task begins with a test that fails. Each is undone by reverting its commit.

## Tasks

The order is by damage: stored data first, then wrong answers to the client.

### 1. A default or check value keeps its backslashes (Medium)

A text holding `\?` loses the backslash: a run of Knex 3 turns the default `a\?b` into `a?b`.
The same escaping writes column defaults and check conditions (`schema-operations.ts`,
`bootstrap.ts`).

Proposed fix: one function in the adapter that writes a text literal holding no `?` character,
used for defaults and conditions.

Done when database tests show that `?`, `\?`, `\\?` and a quote survive, unchanged, as a column
default and in a check, on create and on alter.

### 2. A server failure on a write is not reported as bad input (Medium)

`inFields` in `writes.ts` turns every adapter error except `unavailable` into a validation
error, so a failure such as a full disk or a deadlock answers 400 and is not logged.

Proposed fix: convert only `duplicate_value`, `missing_reference`, `value_required`,
`check_failed` and `invalid_value`; let the rest pass through.

Done when a test with an `other` error on create, update and delete gets that error back, and
the API answers 500 and logs it. The five converted kinds still answer 400.

### 3. Update and delete filters have the limit of queries (Medium)

Requirement N2 allows 50 filter conditions. `queries.ts` enforces it; `writes.ts` does not.

Proposed fix: count the conditions of a write filter and refuse more than 50, sharing the
constant with the queries.

Done when 50 conditions are accepted and 51 are refused with 400, for update and for delete,
including conditions nested in `and`, `or` and `not`.

Not covered: how many records one filter may change. N2 sets no such limit; adding one is the
owner's decision.

### 4. An unreachable database answers 503 while a definition is checked (Low)

`tableVersion` in the adapter's `index.ts` does not convert driver errors, so the request
answers 500.

Proposed fix: convert the error there, as the other adapter operations do.

Done when `tableVersion` against a closed port raises `AdapterError` with kind `unavailable`.

## Checks

`pnpm run verify` with the database exits 0. Against the built API, one accepted and one refused
request for tasks 1 and 3.
