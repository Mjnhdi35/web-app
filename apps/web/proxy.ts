// Sends a visitor without a session to sign in from every page of the admin. Whether the session
// still works is checked by the pages, which ask the API.
import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from './lib/session';

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL('/admin/sign-in', request.url));
}

export const config = {
  matcher: ['/admin', '/admin/((?!sign-in$|session$|api/).*)'],
};
