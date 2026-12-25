import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

export function sendError(response: Response, status: number): void {
  response.status(status).json({ error: { message: STATUS_CODES[status] } });
}

function clientStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined;
  const { status } = error;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

export const notFound: RequestHandler = (_request, response) => {
  sendError(response, 404);
};

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  const status = clientStatus(error);
  if (status === undefined) console.error(error);
  // A response already under way cannot be replaced; Express closes the connection.
  if (response.headersSent) next(error);
  else sendError(response, status ?? 500);
};
