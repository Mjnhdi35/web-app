import { ValidationError } from '@web-app/core';
import { Router } from 'express';
import * as z from 'zod';
import type { Services } from './services.ts';

// The changes themselves are checked by the core; this is only the envelope.
const planBody = z.strictObject({ changes: z.array(z.unknown()) });
const applyBody = z.strictObject({
  plan: z.object({
    baseVersion: z.int(),
    steps: z.array(z.object({ change: z.unknown() })),
  }),
  confirmDataLoss: z.boolean().optional(),
});

function bodyOf<T>(schema: z.ZodType<T>, body: unknown, expected: string): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new ValidationError([], `the body must be ${expected}`);
  return result.data;
}

export function schemaRoutes({ schema, catalog }: Services): Router {
  const router = Router();

  router.post('/plan', async (request, response) => {
    const { changes } = bodyOf(planBody, request.body, '{ "changes": [...] }');
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `plan` checks every change
    response.json(await schema.plan(changes as Parameters<typeof schema.plan>[0]));
  });

  router.post('/apply', async (request, response) => {
    const expected = '{ "plan": <answer of /plan>, "confirmDataLoss"?: boolean }';
    const { plan, confirmDataLoss = false } = bodyOf(applyBody, request.body, expected);
    response.json(await schema.apply(plan, { confirmDataLoss }));
  });

  router.get('/tables', async (request, response) => {
    response.json({ data: await catalog.tables(request.query) });
  });
  router.get('/tables/:name', async (request, response) => {
    response.json(await catalog.table(request.params.name));
  });
  router.get('/changes', async (request, response) => {
    response.json({ data: await catalog.changes(request.query) });
  });
  router.get('/changes/:id', async (request, response) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) throw new ValidationError([], 'the id is a number');
    response.json(await catalog.change(id));
  });

  return router;
}
