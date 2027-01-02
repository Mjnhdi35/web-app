import { Router } from 'express';
import { idOf } from '../http/id.ts';
import type { Services } from '../services.ts';
import { callerOf } from './auth.ts';

/** For the administrator. The jobs are listed through `/system/data/sys_jobs`. */
export function jobRoutes({ jobs }: Services): Router {
  const router = Router();
  router.post('/jobs/:id/retry', async (request, response) => {
    await jobs.retry(callerOf(response), idOf(request.params.id));
    response.status(204).end();
  });
  return router;
}
