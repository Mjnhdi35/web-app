import { administrator, type AuthService, type Caller, type Principal } from '@web-app/core';
import express, { Router, type RequestHandler, type Response } from 'express';
import { refuseBadInput } from '../http/body.ts';
import { sendError } from '../http/errors.ts';

/** Set by `requireToken` for a session or machine token; the administrator has none. */
function principalOf(response: Response): Principal | undefined {
  const { principal }: Record<string, unknown> = response.locals;
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- only `requireToken` sets it
  return principal as Principal | undefined;
}

/** Only for routes behind the token: a request with no principal is the administrator's. */
export const callerOf = (response: Response): Caller => principalOf(response) ?? administrator;

/** The one route open to a caller without a token, so it reads only a small body. */
export function signInRoute(auth: AuthService): Router {
  const router = Router();
  const body = express.json({ limit: '10kb' });
  router.post('/auth/sign-in', body, refuseBadInput, async (request, response) => {
    const issued = await auth.signIn(request.body);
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
  const principal = principalOf(response);
  const administrates = principal === undefined || principal.administrator === true;
  if (administrates || request.path.startsWith('/data/')) next();
  else sendError(response, 403);
};
