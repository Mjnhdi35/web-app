# 0019. Frontend in the monorepo

- Status: Accepted
- Date: 2026-12-29
- Addresses changed by [0032](0032-addresses-without-clashes.md): the admin is under `/admin`, the API of management under `/system`

## Context

The owner asked for a frontend in this repository with React 19, Next.js 16, shadcn and TanStack libraries, the UI as its own package, and chose an admin app first and a public site later. ADR 0001 left the admin interface open. ADR 0006 left cookies to the frontend. Plan 0007 put the admin in phase 9, and plan 0010 (proposed) put the backend first. The design is [0008](../design/0008-frontend.md).

## Decision

- Two Next.js apps, `apps/admin` and later `apps/web`. Packages `ui`, `fields` and `sdk`. pnpm workspaces, without Turborepo.
- The frontend starts now, ahead of the order in plan 0007.
- A frontend uses only the public API.
- The browser holds an `HttpOnly` cookie on the admin's origin; the admin server adds the `Bearer` header. The API gets no cookies and no CORS for this.
- The admin needs a Node.js server; it is not a static export.

## Changed on 2026-12-29

The owner asked for one frontend app. There is no `apps/admin`: `apps/web` holds the admin at its old addresses and the public pages under `/site`. Where this record and the design say two apps, this replaces them. The public pages read an endpoint without a token, so they need no session and no CORS.

## Not chosen

See section 6 of the design.

## Consequences

- A second process to run and to put in the future image.
- The admin must defend against cross-site requests itself.
- Repository tooling gets presets for React, and `verify` gets slower.
- New dependencies, and licence decisions listed in section 2 of the design. Nothing is installed until they are made.
