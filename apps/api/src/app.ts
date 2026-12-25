import express, { type Express } from 'express';
import { requireToken } from './auth.ts';
import { handleError, notFound } from './errors.ts';
import { logRequests } from './request-log.ts';

export interface AppOptions {
  readonly adminToken: string;
  readonly log?: (line: string) => void;
}

/**
 * Routes added by `addRoutes` need the token and come before the 404 and error handlers.
 * Only `/health` is open.
 */
export function createApp(
  { adminToken, log = console.log }: AppOptions,
  addRoutes?: (app: Express) => void,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(logRequests(log));
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });
  app.use(requireToken(adminToken));
  // After the token, so that a stranger's body is never read.
  app.use(express.json({ limit: '1mb' }));
  addRoutes?.(app);
  app.use(notFound);
  app.use(handleError);
  return app;
}
