import type { Express } from 'express';
import { dataRoutes } from './data.ts';
import { endpointRoutes } from './endpoints.ts';
import { roleRoutes } from './roles.ts';
import { schemaRoutes } from './schema.ts';
import { userRoutes } from './users.ts';
import type { Services } from '../services.ts';

/** Every route here sits behind the token, because `createApp` adds them after it. */
export function addApiRoutes(services: Services): (app: Express) => void {
  return (app) => {
    app.use(userRoutes(services));
    app.use('/schema', schemaRoutes(services));
    app.use('/data', dataRoutes(services));
    app.use(roleRoutes(services));
    app.use(endpointRoutes(services.endpoints));
  };
}
