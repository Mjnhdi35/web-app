import type { Auth } from '@web-app/core';
import { Router } from 'express';
import { idOf } from '../http/id.ts';

export function userRoutes(auth: Auth): Router {
  const router = Router();
  router.post('/users', async (request, response) => {
    response.status(201).json({ id: await auth.createUser(request.body) });
  });
  router.patch('/users/:id', async (request, response) => {
    await auth.updateUser(idOf(request.params.id), request.body);
    response.status(204).end();
  });
  router.post('/users/:id/tokens', async (request, response) => {
    response.status(201).json(await auth.createToken(idOf(request.params.id), request.body));
  });
  router.delete('/tokens/:id', async (request, response) => {
    await auth.revokeToken(idOf(request.params.id));
    response.status(204).end();
  });
  return router;
}
