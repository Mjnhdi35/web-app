// Passes a browser call to the API with the session's token (ADR 0019).
import { NextResponse, type NextRequest } from 'next/server';
import { config } from './config';
import { clearSession, fromOwnOrigin, refused, SESSION_COOKIE } from './session';

const MAX_BODY = 1024 * 1024;
// Never `auth/sign-in`: it would answer the browser with a token.
const open = new Set(['data', 'schema', 'users', 'roles', 'tokens', 'endpoints']);

/** The path for the API, or undefined when the browser may not ask for it. */
function target(pathname: string): string | undefined {
  const path = pathname.replace(/^\/admin\/api\//, '');
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return undefined;
    }
    // `fetch` would resolve a dot segment and reach a path that was not checked.
    if (decoded === '' || decoded === '.' || decoded === '..' || /[/\\]/.test(decoded)) {
      return undefined;
    }
    segments.push(decoded);
  }
  const [system, first] = segments;
  if (system !== 'system' || first === undefined) return undefined;
  return open.has(first) || path === 'system/auth/me' ? `/${path}` : undefined;
}

export async function forward(request: NextRequest): Promise<NextResponse> {
  const reads = request.method === 'GET' || request.method === 'HEAD';
  if (!reads && !fromOwnOrigin(request)) return refused(403, 'the request came from another site');
  const path = target(request.nextUrl.pathname);
  if (path === undefined) return refused(404, 'not found');
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token === undefined) return refused(401, 'sign in first');

  const body = reads ? undefined : await request.arrayBuffer();
  if (body !== undefined && body.byteLength > MAX_BODY)
    return refused(413, 'the body is too large');
  const passed = ['content-type', 'idempotency-key'].flatMap((name) => {
    const value = request.headers.get(name);
    return value === null ? [] : [[name, value] as const];
  });
  let answer: Response;
  try {
    answer = await fetch(`${config().apiUrl}${path}${request.nextUrl.search}`, {
      method: request.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...Object.fromEntries(passed),
      },
      ...(body === undefined || body.byteLength === 0 ? {} : { body }),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return refused(502, 'the API did not answer');
  }
  // Only the status, the body and its type go back.
  const response = new NextResponse(answer.status === 204 ? null : await answer.arrayBuffer(), {
    status: answer.status,
    headers: {
      'cache-control': 'no-store',
      'content-type': answer.headers.get('content-type') ?? 'application/json',
    },
  });
  if (answer.status === 401) clearSession(response);
  return response;
}
