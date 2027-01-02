import type { EndpointService } from '@web-app/endpoints';
import { Router } from 'express';
import { callerOf } from './auth.ts';

/** For the administrator. The definitions are listed through `/system/data/sys_endpoint*`. */
export function endpointRoutes(endpoints: EndpointService): Router {
  const router = Router();
  router.post('/endpoints', async (request, response) => {
    response.status(201).json({ id: await endpoints.create(callerOf(response), request.body) });
  });
  router.delete('/endpoints/:name', async (request, response) => {
    await endpoints.delete(callerOf(response), request.params.name);
    response.status(204).end();
  });
  router.put('/endpoints/:name/methods/:method', async (request, response) => {
    const { name, method } = request.params;
    await endpoints.setMethod(callerOf(response), name, method, request.body);
    response.status(204).end();
  });
  router.delete('/endpoints/:name/methods/:method', async (request, response) => {
    const { name, method } = request.params;
    await endpoints.removeMethod(callerOf(response), name, method);
    response.status(204).end();
  });
  return router;
}
