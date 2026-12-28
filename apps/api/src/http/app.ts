import type { Auth } from '@web-app/core';
import express, { type Express } from 'express';
import { onlyAdministrator, ownRoutes, signInRoute } from '../routes/auth.ts';
import { userRoutes } from '../routes/users.ts';
import { requireToken } from './auth.ts';
import { handleError, notFound } from './errors.ts';
import { logRequests } from './request-log.ts';

export interface AppOptions {
  readonly adminToken: string;
  readonly log?: (line: string) => void;
  /** Without it only the administrator token is accepted. */
  readonly auth?: Auth;
}

/**
 * Routes added by `addRoutes` need the administrator and come before the 404 and error
 * handlers. Only `/health` and signing in are open.
 */
export function createApp(
  { adminToken, log = console.log, auth }: AppOptions,
  addRoutes?: (app: Express) => void,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(logRequests(log));
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });
  if (auth !== undefined) app.use(signInRoute(auth));
  app.use(requireToken(adminToken, auth));
  // After the token, so that a stranger's body is never read.
  app.use(express.json({ limit: '1mb' }));
  if (auth !== undefined) app.use(ownRoutes(auth));
  app.use(onlyAdministrator);
  if (auth !== undefined) app.use(userRoutes(auth));
  addRoutes?.(app);
  app.use(notFound);
  app.use(handleError);
  return app;
}
