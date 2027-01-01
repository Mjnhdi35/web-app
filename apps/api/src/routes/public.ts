/** Calling endpoints (ADR 0014). The one place that reads records without asking for a token. */
import { ValidationError } from '@web-app/model';
import { anonymous } from '@web-app/access';
import type { Call, EndpointMethod, EndpointService } from '@web-app/endpoints';
import { check, z } from '@web-app/validation';
import express, { Router, type Request, type RequestHandler, type Response } from 'express';
import type { Identify } from '../http/auth.ts';
import { refuseBadInput } from '../http/body.ts';
import { sendError } from '../http/errors.ts';
import { recordIdOf } from '../http/id.ts';
import { afterText } from '../http/query.ts';
import { openApiOf } from '../openapi.ts';

const page = z.strictObject({
  limit: z.coerce.number().optional(),
  offset: z.coerce.number().optional(),
  after: afterText,
});
const json = express.json({ limit: '1mb' });

/** Who may come in, and what they may then do. */
function doorOf(endpoints: EndpointService, identify: Identify) {
  /** Answers 401 itself; a request without a token is anonymous. */
  const callerFrom = async (request: Request, response: Response) => {
    const caller = await identify(request.headers.authorization);
    if (caller === 'refused') {
      response.set('www-authenticate', 'Bearer');
      sendError(response, 401);
      return 'answered';
    }
    // Only what does not depend on who asks may be kept for others (FN3).
    if (caller === undefined) response.removeHeader('cache-control');
    return caller ?? anonymous;
  };

  const open = async (request: Request, response: Response, method: EndpointMethod) => {
    // The path reaches the database, so it is checked before anything looks a name up.
    await refuseBadInput(request, response, () => undefined);
    const caller = await callerFrom(request, response);
    if (caller === 'answered') return undefined;
    const call = await endpoints.resolve(String(request.params['name']), method, caller);
    if (call === undefined) {
      response.set('www-authenticate', 'Bearer');
      sendError(response, 401);
    }
    return call;
  };

  // The body is read only once the caller may call, so a stranger's is mostly never read.
  const calls = new WeakMap<Response, Call>();
  const gate =
    (method: EndpointMethod): RequestHandler =>
    async (request, response, next) => {
      const call = await open(request, response, method);
      if (call === undefined) return;
      calls.set(response, call);
      next();
    };
  const gated = (response: Response): Call => {
    const call = calls.get(response);
    if (call === undefined) throw new Error('the route lacks its gate');
    return call;
  };

  return { callerFrom, open, gate, gated };
}

export function publicRoutes(endpoints: EndpointService, identify: Identify): Router {
  const router = Router();

  const { callerFrom, open, gate, gated } = doorOf(endpoints, identify);

  router.get('/openapi.json', async (request, response) => {
    const caller = await callerFrom(request, response);
    if (caller === 'answered') return;
    response.json(openApiOf(await endpoints.published(caller)));
  });

  router.get('/api/:name', async (request, response) => {
    const call = await open(request, response, 'get');
    if (call === undefined) return;
    const query = check(page, request.query);
    if (!query.ok) throw new ValidationError([], 'the query takes limit, offset and after only');
    const { records, next } = await call.list(query.value);
    response.json({ data: records, next });
  });

  router.get('/api/:name/:id', async (request, response) => {
    const call = await open(request, response, 'get');
    if (call === undefined) return;
    response.json(await call.get(recordIdOf(request.params.id)));
  });

  router.post('/api/:name', gate('post'), json, refuseBadInput, async (request, response) => {
    const id = await gated(response).create(request.body, request.headers['idempotency-key']);
    response.status(201).json({ id });
  });

  router.patch('/api/:name/:id', gate('patch'), json, refuseBadInput, async (request, response) => {
    const id = recordIdOf(String(request.params['id']));
    await gated(response).update(id, request.body);
    response.json({ id });
  });

  router.delete('/api/:name/:id', async (request, response) => {
    const call = await open(request, response, 'delete');
    if (call === undefined) return;
    const id = recordIdOf(request.params.id);
    await call.delete(id);
    response.json({ id });
  });

  // Nothing else lives under `/api`, so a stranger learns nothing from other paths.
  router.use('/api', (_request, response) => {
    sendError(response, 404);
  });

  return router;
}
