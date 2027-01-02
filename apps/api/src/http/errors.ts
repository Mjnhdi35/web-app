import {
  AdapterError,
  type AdapterErrorKind,
  type FieldError,
  SchemaError,
  ValidationError,
} from '@web-app/model';
import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

export function sendError(
  response: Response,
  status: number,
  message = STATUS_CODES[status],
  fields?: readonly FieldError[],
): void {
  response.status(status).json({ error: { message, ...(fields?.length ? { fields } : {}) } });
}

function clientStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined;
  const { status } = error;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

const schemaStatus = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 };

/** The database is away or too slow; the same request may pass later. */
const later = new Set<AdapterErrorKind>(['unavailable', 'timeout', 'outdated']);

/** What the core refuses is told to the client: its messages hold names, never record values. */
function refusal(error: unknown): { status: number; fields?: readonly FieldError[] } | undefined {
  if (error instanceof ValidationError) return { status: 400, fields: error.fields };
  if (error instanceof SchemaError) {
    return { status: schemaStatus[error.code], fields: error.fields };
  }
  if (error instanceof AdapterError && error.kind !== 'other') {
    return { status: later.has(error.kind) ? 503 : 409 };
  }
  return undefined;
}

export const notFound: RequestHandler = (_request, response) => {
  sendError(response, 404);
};

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  const refused = refusal(error);
  const status = refused?.status ?? clientStatus(error);
  if (status === undefined || status >= 500) console.error(error);
  // A response already under way cannot be replaced; Express closes the connection.
  if (response.headersSent) next(error);
  else if (refused !== undefined && error instanceof Error) {
    sendError(response, refused.status, error.message, refused.fields);
  } else sendError(response, status ?? 500);
};
