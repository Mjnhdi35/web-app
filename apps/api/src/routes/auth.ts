import { type Caller, isAdministrator } from '@web-app/access';
import type { AuthService } from '@web-app/identity';
import express, { Router, type RequestHandler, type Response } from 'express';
import { refuseBadInput } from '../http/body.ts';
import { sendError } from '../http/errors.ts';

/**
 * Who `requireToken` let in. A route it did not run before is refused: a request without a
 * caller is nobody's.
 */
export function callerOf(response: Response): Caller {
  const { caller }: Record<string, unknown> = response.locals;
  if (caller === undefined) {
    throw Object.assign(new Error('the request has no caller'), { status: 401 });
  }
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- only `requireToken` sets it
  return caller as Caller;
}

/** The one route open to a caller without a token, so it reads only a small body. */
export function signInRoute(auth: AuthService): Router {
  const router = Router();
  const body = express.json({ limit: '10kb' });
  router.post('/auth/sign-in', body, refuseBadInput, async (request, response) => {
    const issued = await auth.signIn(request.body, request.ip ?? '');
    if (issued === undefined) sendError(response, 401, 'the email or password is not right');
    else response.json(issued);
  });
  return router;
}

/** What every signed-in user may do, whatever their role. */
export function ownRoutes(auth: AuthService): Router {
  const router = Router();
  router.get('/auth/me', async (_request, response) => {
    response.json(await auth.me(callerOf(response)));
  });
  router.post('/auth/sign-out', async (_request, response) => {
    await auth.signOut(callerOf(response));
    response.status(204).end();
  });
  return router;
}

/**
 * Everything else is for the administrator token and signed-in administrators, except the records: there each route asks what
 * the role of the user grants.
 */
export const onlyAdministrator: RequestHandler = (request, response, next) => {
  const administrates = isAdministrator(callerOf(response));
  if (administrates || request.path.startsWith('/system/data/')) next();
  else sendError(response, 403);
};
