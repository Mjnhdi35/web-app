/** Turns what the database refused into what the caller can correct. */
import type { TableDefinition } from '../model/definition.ts';
import { AdapterError, ValidationError, type AdapterErrorKind } from '../model/errors.ts';
import { filterColumns } from '../model/filter.ts';

/** The other kinds are the server's failures, not a mistake in what was sent. */
const causedByValues = new Set<AdapterErrorKind>([
  'duplicate_value',
  'missing_reference',
  'value_required',
  'check_failed',
  'invalid_value',
]);

/** Database rules are only known to the database; say which fields they cover. */
export function inFields(
  error: unknown,
  definition: TableDefinition,
  path: (field: string) => string,
): unknown {
  if (!(error instanceof AdapterError) || !causedByValues.has(error.kind)) return error;
  const constraint = definition.constraints.find((c) => c.name === error.constraint);
  const index = definition.indexes.find((i) => i.name === error.constraint);
  let columns: readonly string[] = error.column === undefined ? [] : [error.column];
  if (constraint?.kind === 'check') columns = filterColumns(constraint.condition);
  else if (constraint !== undefined) columns = constraint.columns;
  else if (index !== undefined) columns = index.columns.map((c) => c.name);
  if (columns.length > 0) {
    return new ValidationError(columns.map((c) => ({ path: path(c), message: error.message })));
  }
  if (error.kind === 'missing_reference') {
    return new ValidationError([], 'a record is still referred to by another one');
  }
  return new ValidationError([], error.message);
}
