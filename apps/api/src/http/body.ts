import { ValidationError } from '@web-app/core';
import type * as z from '@web-app/zod';
import type { RequestHandler } from 'express';

const MAX_DEPTH = 200;

/** PostgreSQL stores no NUL and no half of a surrogate pair. */
const storable = (text: string) => !text.includes('\0') && text.isWellFormed();

const unstorable = 'the text holds a character that cannot be stored';

function problemIn(body: unknown): string | undefined {
  const open: [unknown, number][] = [[body, 1]];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const [part, depth] = next;
    if (typeof part === 'string' && !storable(part)) return unstorable;
    if (typeof part !== 'object' || part === null) continue;
    // The checks of the core recurse, so a deep body would overflow the stack in them.
    if (depth > MAX_DEPTH) return 'the body is nested too deep';
    for (const [key, child] of Object.entries(part)) {
      if (!storable(key)) return unstorable;
      open.push([child, depth + 1]);
    }
  }
  return undefined;
}

/** Refuses what would fail further in, before anything walks or stores it. */
export const refuseBadInput: RequestHandler = (request, _response, next) => {
  const problem = request.path.includes('%00') ? unstorable : problemIn(request.body);
  if (problem !== undefined) throw new ValidationError([], problem);
  next();
};

/** The request body in the expected envelope; what is inside is checked by the core. */
export function bodyOf<T>(schema: z.ZodType<T>, body: unknown, expected: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ValidationError([], `the body must be ${expected}`);
  return result.data;
}
