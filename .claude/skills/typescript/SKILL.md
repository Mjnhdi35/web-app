---
name: typescript
description: How TypeScript is written in this repository. Use before writing, changing, reviewing or showing any TypeScript, including a .ts file, a test, a script or a snippet answered only in chat, such as a function or a switch over a union, even when it looks trivial. This repository's lint rules reject common habits.
---

# TypeScript

Types are erased at runtime. A type proves nothing about data from outside the program.

## Boundaries

Environment, request input, JSON, database rows and caught errors are `unknown` until checked. Check once where the value enters, then pass a precise type inward.

```ts
// Wrong: claims a shape that nothing verified.
const body: { name: string } = request.body;

// Right.
const body: unknown = request.body;
if (typeof body !== 'object' || body === null || !('name' in body)) throw invalid;
const { name } = body; // still unknown
if (typeof name !== 'string') throw invalid;
```

## Types

- No `any` or `!`. Narrow with `typeof`, `in`, `instanceof` or a discriminant.
- `as const` is fine. Any other `as` fails lint; when nothing can narrow the value, disable `@typescript-eslint/consistent-type-assertions` on that line and give the reason after `--`.
- Model states as a discriminated union, not optional fields that are only valid together. A switch over a union must list every member; a `default` branch does not count.
- Let inference type locals. Annotate parameters and the return type of exports.
- `satisfies` checks a literal without widening it.
- A generic earns its place when it links two positions (input to output). Used once, it is a disguised assertion.
- `??` for missing values; `||` also replaces `0`, `''` and `false`.

## Errors

- A thrown value is `unknown`. Check `instanceof Error` before reading it.
- Wrap with `new Error('context', { cause: error })`.
- Do not catch only to log and continue: handle it or let it propagate.

## This compiler setup

Node runs the source by stripping types: no `enum`, `namespace` or parameter properties; type-only imports need `type`; relative imports end in `.ts`. `tooling/typescript/base.json` holds the rest.

## Tests

Assert behaviour through the public function or a real request. A test that passes before the change proves nothing about it.
