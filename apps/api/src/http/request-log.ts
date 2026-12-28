import type { RequestHandler } from 'express';

/** One line per request. The query, headers and body may hold secrets or records. */
export function logRequests(log: (line: string) => void): RequestHandler {
  return (request, response, next) => {
    const started = Date.now();
    const [path = ''] = request.originalUrl.split('?');
    // "close" also follows a client that went away before the answer was sent.
    response.once('close', () => {
      const status = response.writableFinished ? String(response.statusCode) : 'aborted';
      log(`${request.method} ${path} ${status} ${String(Date.now() - started)}ms`);
    });
    next();
  };
}
