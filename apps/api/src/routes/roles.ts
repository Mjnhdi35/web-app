import { Router } from 'express';
import { idOf } from '../http/id.ts';
import type { Services } from '../services.ts';
import { callerOf } from './auth.ts';

/** For the administrator. The roles and permissions are listed through `/system/data/sys_*`. */
export function roleRoutes({ roles }: Services): Router {
  const router = Router();
  router.post('/roles', async (request, response) => {
    response.status(201).json({ id: await roles.createRole(callerOf(response), request.body) });
  });
  router.delete('/roles/:id', async (request, response) => {
    await roles.deleteRole(callerOf(response), idOf(request.params.id));
    response.status(204).end();
  });
  router.put('/roles/:id/permissions/:table/:action', async (request, response) => {
    const { id, table, action } = request.params;
    await roles.grant(callerOf(response), idOf(id), table, action, request.body);
    response.status(204).end();
  });
  router.delete('/roles/:id/permissions/:table/:action', async (request, response) => {
    const { id, table, action } = request.params;
    await roles.revokeGrant(callerOf(response), idOf(id), table, action);
    response.status(204).end();
  });
  router.put('/users/:id/role', async (request, response) => {
    await roles.assignRole(callerOf(response), idOf(request.params.id), request.body);
    response.status(204).end();
  });
  router.delete('/users/:id/role', async (request, response) => {
    await roles.removeUserRole(callerOf(response), idOf(request.params.id));
    response.status(204).end();
  });
  return router;
}
