import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthService } from '@web-app/core';
import type { RequestHandler } from 'express';
import { sendError } from './errors.ts';

// Digests have one length, so the comparison takes the same time for any guess.
const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Lets through the administrator token from the environment and, when `auth` is given,
 * the token of a session or a machine, whose principal is kept for the routes.
 */
export function requireToken(token: string, auth?: AuthService): RequestHandler {
  const expected = digest(`Bearer ${token}`);
  return async (request, response, next) => {
    const header = request.headers.authorization ?? '';
    if (timingSafeEqual(digest(header), expected)) {
      next();
      return;
    }
    const given = /^Bearer ([\w-]{43})$/.exec(header)?.[1];
    const principal = given === undefined ? undefined : await auth?.authenticate(given);
    if (principal !== undefined) {
      response.locals['principal'] = principal;
      next();
      return;
    }
    response.set('www-authenticate', 'Bearer');
    sendError(response, 401);
  };
}
