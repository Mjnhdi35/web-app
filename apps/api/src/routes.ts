import type { Express } from 'express';
import { dataRoutes } from './data-routes.ts';
import { roleRoutes } from './role-routes.ts';
import { schemaRoutes } from './schema-routes.ts';
import type { Services } from './services.ts';

/** Every route here sits behind the token, because `createApp` adds them after it. */
export function addApiRoutes(services: Services): (app: Express) => void {
  return (app) => {
    app.use('/schema', schemaRoutes(services));
    app.use('/data', dataRoutes(services));
    app.use(roleRoutes(services));
  };
}
