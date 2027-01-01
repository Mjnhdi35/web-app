/** Refusals that say which input they are about, so a form can mark it. */
import { SchemaError } from '@web-app/model';

/** `where` is for the sentence; `path` is the input inside the change, as `column.name`. */
export const refusal = (where: string, message: string, path: string): SchemaError =>
  new SchemaError(`${where}: ${message}`, 'invalid', [{ path, message }]);

/** The same error with its inputs named from further out. */
export function below(at: string, error: unknown): unknown {
  if (!(error instanceof SchemaError) || error.fields.length === 0) return error;
  const fields = error.fields.map(({ path, message }) => ({ path: `${at}.${path}`, message }));
  return new SchemaError(error.message, error.code, fields);
}
