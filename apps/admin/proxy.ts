// Sends a visitor without a session to sign in. Whether the session still works is checked
// by the pages, which ask the API.
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from './lib/session';

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  matcher: ['/((?!sign-in|session|api/|_next/|icon\\.svg).*)'],
};
