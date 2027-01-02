// Signing in and out. The token goes into a cookie scripts cannot read, never into a body.
import { ApiError } from '@web-app/sdk';
import { check, z } from '@web-app/validation';
import { NextResponse, type NextRequest } from 'next/server';
import {
  apiAs,
  apiFor,
  clearSession,
  fromOwnOrigin,
  refused,
  SESSION_COOKIE,
  setSession,
} from '../../../lib/session';

const credentials = z.object({ email: z.string(), password: z.string() });

export async function POST(request: NextRequest) {
  if (!fromOwnOrigin(request)) return refused(403, 'the request came from another site');
  const body: unknown = await request.json().catch(() => undefined);
  const given = check(credentials, body);
  if (!given.ok) return refused(400, 'give an email and a password');
  try {
    const issued = await apiFor(request).auth.signIn(given.value.email, given.value.password);
    const user = await apiAs(issued.token).auth.me();
    if (!user.is_administrator) {
      await apiAs(issued.token).auth.signOut();
      return refused(403, 'this account is not an administrator');
    }
    const response = new NextResponse(null, { status: 204 });
    setSession(response, issued.token, issued.expiresAt);
    return response;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return error.status === 0
      ? refused(502, 'the API did not answer')
      : refused(error.status, error.message);
  }
}

export async function DELETE(request: NextRequest) {
  if (!fromOwnOrigin(request)) return refused(403, 'the request came from another site');
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token !== undefined) {
    try {
      await apiAs(token).auth.signOut();
    } catch (error) {
      // A session the API no longer knows is over already.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
  }
  const response = new NextResponse(null, { status: 204 });
  clearSession(response);
  return response;
}
