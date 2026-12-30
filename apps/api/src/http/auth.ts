import { createHash, timingSafeEqual } from 'node:crypto';
import { administrator, type AuthService, type Caller } from '@web-app/core';
import type { RequestHandler } from 'express';
import { sendError } from './errors.ts';

// Digests have one length, so the comparison takes the same time for any guess.
const digest = (value: string) => createHash('sha256').update(value).digest();

/** Who an `Authorization` header stands for: nobody without one. */
export type Identify = (header: string | undefined) => Promise<Caller | 'refused' | undefined>;

/**
 * Accepts the administrator token from the environment and, when `auth` is given, the
 * token of a session or a machine.
 */
export function identifier(token: string, auth?: AuthService): Identify {
  const expected = digest(`Bearer ${token}`);
  return async (header) => {
    if (header === undefined) return undefined;
    if (timingSafeEqual(digest(header), expected)) return administrator;
    const given = /^Bearer ([\w-]{43})$/.exec(header)?.[1];
    const principal = given === undefined ? undefined : await auth?.authenticate(given);
    return principal ?? 'refused';
  };
}

/** Lets through every accepted caller, and keeps the principal for the routes. */
export function requireToken(identify: Identify): RequestHandler {
  return async (request, response, next) => {
    const caller = await identify(request.headers.authorization);
    if (caller === undefined || caller === 'refused') {
      response.set('www-authenticate', 'Bearer');
      sendError(response, 401);
      return;
    }
    if (caller !== administrator) response.locals['principal'] = caller;
    next();
  };
}
