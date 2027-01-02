import { createClient } from '@web-app/sdk';
import { NextResponse, type NextRequest } from 'next/server';
import { config } from './config';

// `__Host-` makes the browser require `Secure`, `Path=/` and no domain.
export const SESSION_COOKIE = '__Host-session';

const attributes = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;

export const apiAs = (token?: string) =>
  createClient({ baseUrl: config().apiUrl, ...(token === undefined ? {} : { token }) });

/** For signing in: also tells the API where the person is, when a proxy in front knows it. */
export function apiFor(request: NextRequest) {
  const address = config().behindProxy ? request.headers.get('x-forwarded-for') : null;
  if (address === null) return apiAs();
  return createClient({
    baseUrl: config().apiUrl,
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set('x-forwarded-for', address);
      return fetch(url, { ...init, headers });
    },
  });
}

export const refused = (status: number, message: string) =>
  NextResponse.json({ error: { message } }, { status, headers: { 'cache-control': 'no-store' } });

/** A request that changes something must come from the admin's own pages. */
export const fromOwnOrigin = (request: NextRequest) =>
  request.headers.get('origin') === config().adminOrigin;

export function setSession(response: NextResponse, token: string, expiresAt: string | null) {
  response.cookies.set(SESSION_COOKIE, token, {
    ...attributes,
    ...(expiresAt === null ? {} : { expires: new Date(expiresAt) }),
  });
}

export function clearSession(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', { ...attributes, maxAge: 0 });
}
