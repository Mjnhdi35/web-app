import { Router } from 'express';
import { idOf } from '../http/id.ts';
import type { Services } from '../services.ts';
import { callerOf } from './auth.ts';

export function userRoutes({ users }: Services): Router {
  const router = Router();
  router.post('/users', async (request, response) => {
    response.status(201).json({ id: await users.createUser(callerOf(response), request.body) });
  });
  router.patch('/users/:id', async (request, response) => {
    await users.updateUser(callerOf(response), idOf(request.params.id), request.body);
    response.status(204).end();
  });
  router.post('/users/:id/tokens', async (request, response) => {
    const id = idOf(request.params.id);
    response.status(201).json(await users.issueToken(callerOf(response), id, request.body));
  });
  router.delete('/tokens/:id', async (request, response) => {
    await users.revokeToken(callerOf(response), idOf(request.params.id));
    response.status(204).end();
  });
  return router;
}
