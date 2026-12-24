import express, { type Express } from 'express';
import { handleError, notFound } from './errors.ts';

/** Routes added by `addRoutes` come before the 404 and error handlers. */
export function createApp(addRoutes?: (app: Express) => void): Express {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });
  addRoutes?.(app);
  app.use(notFound);
  app.use(handleError);
  return app;
}
