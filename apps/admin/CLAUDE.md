# apps/admin

The admin application: Next.js 16, App Router (design 0008, section 4). So far a shell with one page, laid out as the Next.js and shadcn documentation do (`app/`, `components/`, the alias `@/*`, Cache Components on); sign-in waits for ADR 0020.

- `pnpm run dev` at the root serves this app on port 3001 with the API on 3000, and rebuilds the packages it imports. `pnpm --filter @web-app/admin dev` serves the app alone.
- `dev` first builds the packages the app depends on, because `sdk`, `fields` and `validation` are read from `dist/`; the app alone does not rebuild them after a change. `ui` is read from source.
- `typecheck` runs `next typegen` first, for the types Next generates.
- Sign-in is `app/session/route.ts`; the browser reaches the API only through `/api/*` (`lib/forward.ts`). The token stays in the `__Host-session` cookie: never put it in a body, a prop or a client component. A page behind sign-in goes under `app/(app)/` and asks `currentAdministrator()`.
- It reaches data through the API only; lint refuses `core`, adapters, `knex` and `pg`.
- Components come from `@web-app/ui`. Tailwind for layout, `*.module.css` for what utilities express badly.
- `next-env.d.ts` is generated and ignored; `types.d.ts` gives the Next types to lint and typecheck.
- `images.unoptimized` stays while `sharp` is left out.

## Next.js knowledge

This Next.js version may differ from what you remember. Before writing code, read the guide for it in `node_modules/next/dist/docs/` (in this folder; `llms.txt` there is the index).

The `next-dev-loop` skill checks a change in a running app. It needs the `agent-browser` command, which is not installed; ask the owner first.

- `e2e/` opens the built app in the installed Chrome, or Edge on Windows (`BROWSER_CHANNEL` picks another).
- Records are `components/records.tsx` (TanStack Table) and `record-form.tsx` (TanStack Form); they call the API through `lib/client.ts`. Page and sort live in the address, filter values never do.
