import { type Gateway, ownerOf } from '@web-app/gateway';
import type { AuthService } from '@web-app/identity';
import type { EndpointService } from '@web-app/endpoints';
import express, { type Express, type RequestHandler } from 'express';
import { onlyAdministrator, ownRoutes, signInRoute } from '../routes/auth.ts';
import { publicRoutes } from '../routes/public.ts';
import { identifier, requireToken } from './auth.ts';
import { cors } from './cors.ts';
import { refuseBadInput } from './body.ts';
import { handleError, notFound } from './errors.ts';
import type { ChangeStreams } from './change-streams.ts';
import { closeWhenStopping, type Readiness, readyRoute } from './readiness.ts';
import { logRequests } from './request-log.ts';

export interface AppOptions {
  readonly adminToken: string;
  readonly log?: (line: string) => void;
  /** Without it only the administrator token is accepted. */
  readonly auth?: AuthService;
  /** Without it there is no `/api` and no `/openapi.json`. */
  readonly endpoints?: EndpointService;
  /** Origins whose pages may read the answers; none by default. */
  readonly corsOrigins?: readonly string[];
  /** Without it only the API answers; with it the web app answers every other address. */
  readonly gateway?: Gateway | undefined;
  /** Without it there is no `/changes`. */
  readonly changes?: ChangeStreams;
  /** Without it there is no `/ready`. */
  readonly readiness?: Readiness;
  /** The proxies whose word is taken for where a request comes from; none by default. */
  readonly trustedProxies?: readonly string[];
}

const toWeb =
  (gateway: Gateway): RequestHandler =>
  async (request, response, next) => {
    if (ownerOf(request.originalUrl) === 'api') {
      next();
      return;
    }
    const { ip = '', protocol } = request;
    await gateway.pass(request, response, { address: ip, protocol });
  };

/**
 * Routes added by `addRoutes` need the administrator and come before the 404 and error
 * handlers. Open without a token: `/health`, `/ready`, `/changes`, signing in, and what endpoints make public.
 */
export function createApp(
  {
    adminToken,
    log = console.log,
    auth,
    endpoints,
    corsOrigins = [],
    trustedProxies = [],
    readiness,
    changes,
    gateway,
  }: AppOptions,
  addRoutes?: (app: Express) => void,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', [...trustedProxies]);
  app.use(logRequests(log));
  // Before the headers below: the web app says itself what may be stored.
  if (gateway !== undefined) app.use(toWeb(gateway));
  app.use((_request, response, next) => {
    // Answers depend on who asks and hold what people typed.
    response.set({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    next();
  });
  app.use(cors(corsOrigins));
  if (readiness !== undefined) {
    app.use(closeWhenStopping(readiness));
    app.get('/ready', readyRoute(readiness));
  }
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });
  // Open to everybody: it names only endpoints that are public.
  if (changes !== undefined) app.get('/changes', changes.route);
  if (auth !== undefined) app.use('/system', signInRoute(auth));
  const identify = identifier(adminToken, auth);
  if (endpoints !== undefined) app.use(publicRoutes(endpoints, identify));
  app.use(requireToken(identify));
  // After the token, so that a stranger's body is never read.
  app.use(express.json({ limit: '1mb' }));
  app.use(refuseBadInput);
  if (auth !== undefined) app.use('/system', ownRoutes(auth));
  app.use(onlyAdministrator);
  addRoutes?.(app);
  app.use(notFound);
  app.use(handleError);
  return app;
}
