import { ValidationError } from '@web-app/core';
import { Router } from 'express';
import * as z from '@web-app/zod';
import { bodyOf } from '../http/body.ts';
import type { Services } from '../services.ts';
import { callerOf } from './auth.ts';

// The changes themselves are checked by the core; this is only the envelope.
const planBody = z.strictObject({ changes: z.array(z.unknown()) });
const applyBody = z.strictObject({
  plan: z.object({
    baseVersion: z.int(),
    steps: z.array(z.object({ change: z.unknown() })),
  }),
  confirmDataLoss: z.boolean().optional(),
});

export function schemaRoutes({ changes: schema, definitions }: Services): Router {
  const router = Router();

  router.post('/plan', async (request, response) => {
    const { changes } = bodyOf(planBody, request.body, '{ "changes": [...] }');
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `plan` checks every change
    const wanted = changes as Parameters<typeof schema.plan>[1];
    response.json(await schema.plan(callerOf(response), wanted));
  });

  router.post('/apply', async (request, response) => {
    const expected = '{ "plan": <answer of /plan>, "confirmDataLoss"?: boolean }';
    const { plan, confirmDataLoss = false } = bodyOf(applyBody, request.body, expected);
    response.json(await schema.apply(callerOf(response), plan, { confirmDataLoss }));
  });

  router.get('/tables', async (request, response) => {
    response.json({ data: await definitions.listTables(callerOf(response), request.query) });
  });
  router.get('/tables/:name', async (request, response) => {
    response.json(await definitions.getTable(callerOf(response), request.params.name));
  });
  router.get('/changes', async (request, response) => {
    response.json({ data: await schema.listChanges(callerOf(response), request.query) });
  });
  router.get('/changes/:id', async (request, response) => {
    const id = Number(request.params.id);
    if (!Number.isInteger(id)) throw new ValidationError([], 'the id is a number');
    response.json(await schema.getChange(callerOf(response), id));
  });

  return router;
}
