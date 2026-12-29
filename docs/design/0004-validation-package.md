# 0004. A validation package built on zod

- Status: Approved by the owner on 2026-12-29.
- Date: 2026-12-29

## Requirement

The owner: "Thay packages/zod. Không phải để zod vào mà ta làm ra package dùng zod để dự án dùng những thứ từ zod đem lại." (Replace `packages/zod`. Do not just bring zod in: make a package that uses zod, so that the project uses what zod brings.)

Today `@web-app/zod` is one line, `export * from 'zod'`. Every caller turns a failed parse into an error by itself:

| Place                                   | What it writes by hand                        |
| --------------------------------------- | --------------------------------------------- |
| `core/src/security/identity.ts` `parse` | `safeParse`, then `ValidationError`           |
| `core/src/schema/types.ts` `parse`      | `safeParse`, issues joined with a prefix      |
| `core/src/changes/requests.ts`          | `safeParse`, issues joined into `SchemaError` |
| `core/src/records/query.ts`             | `safeParse`, the same join again              |
| `api/src/http/body.ts` `bodyOf`         | `safeParse`, then `ValidationError`           |
| `api/src/config.ts`                     | the same text-to-integer pipeline twice       |

## Model

`packages/validation`, named `@web-app/validation`, replaces `packages/zod`. It depends on zod and on no package of ours. It owns three things:

1. The only way into zod.
2. One shape for what is wrong with a value, and one way to check.
3. Rules that are generic and written more than once.

Rules that describe our product (email, password, table and field names, filters) stay in `core`.

## Contract

```ts
/** For building schemas. */
export * as z from 'zod';

export interface Problem {
  /** For example `items.1.quantity`; empty for the value itself. */
  readonly path: string;
  readonly message: string;
}

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problems: readonly Problem[] };

export function check<T>(schema: z.ZodType<T>, input: unknown): Checked<T>;

/** The value, or the error the caller makes from the problems. */
export function parse<T>(
  schema: z.ZodType<T>,
  input: unknown,
  refuse: (problems: readonly Problem[]) => Error,
): T;

/** `path: message`, joined with `; `. `at` is put before every path. */
export function describeProblems(problems: readonly Problem[], at?: string): string;

/** An integer written as digits, as environment variables are. */
export function integerText(range: {
  readonly min: number;
  readonly max: number;
  readonly fallback: number;
}): z.ZodType<number>;

/** A string, a number or a boolean. */
export const scalar: z.ZodType<string | number | boolean>;
```

## Use

No endpoint, response or message changes. Each caller keeps its own error:

```ts
parse(email, input, () => new ValidationError([], 'give an email'));

parse(schema, changes, (problems) => new SchemaError(describeProblems(problems)));
```

`Problem` has the shape of `FieldError` in `core`, so `new ValidationError(problems)` typechecks where field errors are wanted. No caller does that yet.

## Errors and limits

- The package defines no error class: which error, and so which HTTP status, is the caller's choice.
- `check` and `parse` add no limit on size or depth. The depth and storable-text checks stay in `api/src/http/body.ts`.
- `describeProblems` adds no input values of its own. Messages come from zod or from our schemas, and may name unknown keys, as they do today.
- Lint refuses an import of `zod` outside `packages/validation`, and a `safeParse` call outside it.

## Constraints

No SQL or Knex is involved, `core` still depends on no adapter, and there is no schema change or migration of data.

## Not chosen

- Hiding zod behind builders of our own: it repeats zod's API, loses its types and has to grow with every new rule.
- Keeping the re-export and adding helpers in `core`: `api` configuration would depend on `core` for something that is not the core's.
- Moving `ValidationError` into the package: it is part of what `core` raises, beside `SchemaError` and `AdapterError`.
- JSON Schema and OpenAPI output: plan 0011 leaves OpenAPI out, and it has no caller.

## Change needed

1. Add `packages/validation` with tests; remove `packages/zod`.
2. Move the imports and the parse sites in `core` and `api`.
3. Add the two lint rules in `tooling/eslint`.
4. Update the root `CLAUDE.md` table (needs the owner's approval) and plan 0011's "What is used where".

No new third-party package. The lockfile changes for the renamed workspace package.

## Test ideas

- `check` gives the value with defaults and transforms applied.
- A nested failure gives the path `items.1.quantity`; a failure of the value itself gives an empty path.
- `parse` throws exactly what `refuse` returns and does not call it on success.
- `describeProblems` with and without `at`, and with several problems.
- `integerText`: absent gives the fallback; `0`, `65536`, `1e3`, `-1`, a space and an empty string are refused.
- The existing `core` and `api` tests pass with their assertions unchanged.
- Lint fails on `import 'zod'` and on `safeParse` outside the package.
