import type { Express } from 'express';
import { dataRoutes } from './data.ts';
import { endpointRoutes } from './endpoints.ts';
import { jobRoutes } from './jobs.ts';
import { roleRoutes } from './roles.ts';
import { schemaRoutes } from './schema.ts';
import { userRoutes } from './users.ts';
import type { Services } from '../services.ts';

/** Every route here sits behind the token, because `createApp` adds them after it. */
export function addApiRoutes(services: Services): (app: Express) => void {
  return (app) => {
    app.use('/system/schema', schemaRoutes(services));
    app.use('/system/data', dataRoutes(services));
    app.use(
      '/system',
      userRoutes(services),
      roleRoutes(services),
      jobRoutes(services),
      endpointRoutes(services.endpoints),
    );
  };
}
