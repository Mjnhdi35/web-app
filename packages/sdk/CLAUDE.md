# packages/sdk

The typed HTTP client of the API, for the frontends (design 0008, section 3). It runs in a browser and in Node.

- `src/client.ts`: `createClient`, one group of methods per part of the API. Names go through `segment`, which refuses `.` and `..`. Nothing is retried.
- `src/schemas.ts`: the answers, checked at run time; the types come from the schemas.
- `src/errors.ts`: `ApiError`; `status` 0 means no answer.
- It imports no core or adapter (lint). A change to an answer of the API changes `schemas.ts` and `apps/api/e2e/sdk.test.ts`.
