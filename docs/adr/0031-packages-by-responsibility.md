# 0031. Packages by responsibility

- Status: Accepted by the owner on 2027-01-01, with plan 0019
- Date: 2027-01-01

## Context

The owner asks for packages that are true to their meaning, with layers between them, and for no god class and no god package. `core` holds almost half of the code and eight responsibilities, and its folders need each other. Jobs, workflows, files and plugins are still to come and would be added to it.

Details and measurements: [design 0017](../design/0017-packages-and-layers.md).

## Decision

- Every package answers one question and has a place in one layer. It imports only from lower layers.
- `core` is taken apart into `model`, `database`, `metadata`, `access`, `records`, `schema-change`, `identity`, `endpoints` and `kernel`, and then goes away.
- General parts live in `structures` (data in memory) and `flow-control` (how much, how often, when again). There is no `utils`, `common` or `toolkit`.
- Use cases do not import each other. The app joins them through contracts.
- A test checks the layers; lint limits the length and the paths of a function.
- A package is made in the change that first uses it.
- Code is untangled inside `core` first and lifted into packages afterwards.

## Not chosen

- Folders in one package with lint rules: fewer manifests, but `core` would keep growing and everything stays reachable from everywhere.
- All packages at once: one change too large to review.
- One service per package: the program stays one process until a measurement says otherwise.

## Consequences

- This replaces the package table of ADR 0005; the rest of that record stays.
- More manifests and build steps.
- A new kind of schema change is one file, not a change to three long functions.
- Behaviour, API and database do not change.
