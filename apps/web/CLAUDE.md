# apps/web

The one frontend app (ADR 0019): Next.js 16, App Router (design 0008, section 4). The admin manages records, tables, endpoints, users, roles and tokens; the public pages are under `/site`. Laid out as the Next.js and shadcn documentation do (`app/`, `components/`, the alias `@/*`, Cache Components on).

- `pnpm run dev` at the root serves this app on port 3001 with the API on 3000, and rebuilds the packages it imports. `pnpm --filter @web-app/web dev` serves the app alone.
- `dev` first builds the packages the app depends on, because `sdk` and `validation` are read from `dist/`; the app alone does not rebuild them after a change. `ui` is read from source.
- `typecheck` runs `next typegen` first, for the types Next generates.
- Sign-in is `app/session/route.ts`; the browser reaches the API only through `/api/*` (`lib/forward.ts`). The token stays in the `__Host-session` cookie: never put it in a body, a prop or a client component. A page behind sign-in goes under `app/(app)/` and asks `currentAdministrator()`.
- `app/site/` needs no session (`proxy.ts` leaves it out): it reads the public endpoint `CONTENT_ENDPOINT` without a token (`lib/site-content.ts`, `lib/site-config.ts`), cached with `use cache`. Never send it the session.
- It reaches data through the API only; lint refuses `core`, adapters, `knex` and `pg`.
- `lib/fields.ts` turns what a person types into the value of a field, and `lib/table-form.ts` makes a form from a table. The core stays the authority: a check here only gives an early message. `lib/**/*.test.ts` run from the source.
- Components come from `@web-app/ui`. Tailwind for layout, `*.module.css` for what utilities express badly.
- `next-env.d.ts` is generated and ignored; `types.d.ts` gives the Next types to lint and typecheck.
- `images.unoptimized` stays while `sharp` is left out.

## Next.js knowledge

This Next.js version may differ from what you remember. Before writing code, read the guide for it in `node_modules/next/dist/docs/` (in this folder; `llms.txt` there is the index).

The `next-dev-loop` skill checks a change in a running app. It needs the `agent-browser` command, which is not installed; ask the owner first.

- `e2e/` opens the built app in the installed Chrome, or Edge on Windows (`BROWSER_CHANNEL` picks another).
- A form is `ModelForm` and a list is `DataTable`, both from `@web-app/ui`; do not write another. They call the API through `lib/client.ts`. Page and sort live in the address, filter values never do.
- `hooks/`: `useRows` reads a system table, `useAction` writes from a button, `usePlan` proposes and applies a schema change.
- A page that was left stays in the document, hidden: ids come from `useId`.
