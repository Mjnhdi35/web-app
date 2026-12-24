# Dependencies

- Add, remove or update a package only when the user asked for it. Say why it is needed and what it costs.
- Use pnpm with one lockfile at the root. Commit the lockfile with the manifest change.
- TypeScript stays on 6.0 until `typescript-eslint` supports a newer version.

Check: `pnpm install --frozen-lockfile` exits 0.
