import { AdapterError, type AdapterErrorKind } from '@web-app/model';

const kinds: Record<string, [AdapterErrorKind, string]> = {
  '23505': ['duplicate_value', 'a value that must be unique is already used'],
  '23503': ['missing_reference', 'a referenced record is missing or still in use'],
  '23502': ['value_required', 'a required value is missing'],
  '23514': ['check_failed', 'a value breaks a check'],
  '42P07': ['name_taken', 'the database already uses that name'],
  '42701': ['name_taken', 'the database already uses that column name'],
  '42P01': ['outdated', 'the table has changed meanwhile; try again'],
  '42703': ['outdated', 'the table has changed meanwhile; try again'],
  '40P01': ['collision', 'another change met this one; try again'],
  '40001': ['collision', 'another change met this one; try again'],
  '57014': ['timeout', 'the database took too long'],
  '57P01': ['unavailable', 'the database is closing connections'],
  '57P03': ['unavailable', 'the database is starting or stopping'],
  '53300': ['unavailable', 'the database has no free connection'],
};

const unreachable = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE']);

/** What the driver and the pool report without a code. */
function withoutCode(error: object): AdapterError | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.name === 'KnexTimeoutError') {
    return new AdapterError('unavailable', 'every connection to the database is in use');
  }
  return /^(Connection terminated|timeout expired)/.test(error.message)
    ? new AdapterError('unavailable', 'the connection to the database was lost')
    : undefined;
}

/**
 * Driver errors carry a code and a message with the statement in it; only the code is kept.
 * Anything else is our own error and passes through.
 */
export function toAdapterError(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  if (!('code' in error)) return withoutCode(error) ?? error;
  const { code } = error;
  if (typeof code !== 'string') return error;
  // 08P01 is a statement the protocol cannot carry, sent over a working connection.
  if (unreachable.has(code) || (code.startsWith('08') && code !== '08P01')) {
    return new AdapterError('unavailable', 'the database cannot be reached');
  }
  if (!/^[0-9A-Z]{5}$/.test(code)) return error;
  const [kind, message] =
    kinds[code] ??
    (code.startsWith('22')
      ? (['invalid_value', 'a value does not fit its column'] as const)
      : (['other', `the database refused the operation (code ${code})`] as const));
  const text = (key: string) => {
    const value: unknown = Reflect.get(error, key);
    return typeof value === 'string' ? value : undefined;
  };
  return new AdapterError(kind, message, {
    constraint: text('constraint'),
    column: text('column'),
  });
}
