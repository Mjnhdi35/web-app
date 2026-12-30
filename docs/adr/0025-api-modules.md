# 0025. The API is laid out as modules, in the manner of NestJS

- Status: Proposed
- Date: 2026-12-30

## Context

The owner asked for the API to be written as modules like NestJS, file names included. The design is [0013](../design/0013-api-modules.md).

## Decision

- `apps/api` is split into feature modules with controllers and providers, wired by `awilix`. NestJS is not a dependency.
- Every controller declares who may call it; handlers receive the caller as an argument.
- Files are named `<name>.<kind>.ts`; tests of the API are `*.spec.ts` and `*.e2e-spec.ts`.
- Business rules stay in `@web-app/core`.

## Consequences

- Imports and tests of the API change with the files.
- The repository has two test endings until the other packages change too.
