import { SchemaError, type Auth, type Principal } from '@web-app/core';
import express, { Router, type RequestHandler, type Response } from 'express';
import { sendError } from './errors.ts';
import { idOf } from './id.ts';

/** Set by `requireToken` for a session or machine token; the administrator has none. */
export function principalOf(response: Response): Principal | undefined {
  const { principal }: Record<string, unknown> = response.locals;
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- only `requireToken` sets it
  return principal as Principal | undefined;
}

/** The one route open to a caller without a token, so it reads only a small body. */
export function signInRoute(auth: Auth): Router {
  const router = Router();
  router.post('/auth/sign-in', express.json({ limit: '10kb' }), async (request, response) => {
    const issued = await auth.signIn(request.body);
    if (issued === undefined) sendError(response, 401, 'the email or password is not right');
    else response.json(issued);
  });
  return router;
}

/** What every signed-in user may do, whatever their role. */
export function ownRoutes(auth: Auth): Router {
  const router = Router();
  router.get('/auth/me', async (_request, response) => {
    const principal = principalOf(response);
    const user = principal === undefined ? undefined : await auth.user(principal.userId);
    if (user === undefined) throw new SchemaError('the administrator is no user', 'not_found');
    response.json(user);
  });
  router.post('/auth/sign-out', async (_request, response) => {
    const sessionId = principalOf(response)?.sessionId;
    if (sessionId === undefined) throw new SchemaError('only a session can sign out');
    await auth.signOut(sessionId);
    response.status(204).end();
  });
  return router;
}

/**
 * Everything else is the administrator's, except the records: there each route asks what
 * the role of the user grants.
 */
export const onlyAdministrator: RequestHandler = (request, response, next) => {
  if (principalOf(response) === undefined || request.path.startsWith('/data/')) next();
  else sendError(response, 403);
};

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
