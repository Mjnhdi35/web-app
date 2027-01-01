import { fits, ruleProblem } from '@web-app/validation';
import type { ColumnModel, Row, TableDefinition } from './definition.ts';
import type { FieldError } from './errors.ts';
import { namesOf } from './names.ts';

interface Options {
  /** For an update: what is left out stays as it is. */
  readonly partial?: boolean;
  /** The column that receives the id of the record this one is nested in. */
  readonly parentColumn?: string;
}

/** Why nobody may send this field, whatever the value. */
function unwritable(
  column: ColumnModel,
  { partial = false, parentColumn }: Options,
): string | undefined {
  if (column.identity && column.type !== 'uuid') return 'is set by the database';
  if (column.identity && partial) return 'cannot be changed';
  if (column.auto !== undefined) return 'is set by the server';
  return column.name === parentColumn ? 'is set by the relation' : undefined;
}

function unfit(column: ColumnModel, value: unknown): string | undefined {
  if (value === null) return column.is_nullable ? undefined : 'may not be empty';
  if (fits(column, value)) return ruleProblem(column, value);
  const limit = column.length === null ? '' : ` of at most ${String(column.length)} characters`;
  return `must be of type ${column.type}${limit}`;
}

/** Problems with the values of one record. */
export function problems(
  definition: TableDefinition,
  values: Row,
  path: (field: string) => string,
  options: Options = {},
): FieldError[] {
  const { columns } = namesOf(definition);
  const found = Object.entries(values).flatMap(([field, value]) => {
    const column = columns.get(field);
    const message =
      column === undefined
        ? 'no such field'
        : (unwritable(column, options) ?? unfit(column, value));
    return message === undefined ? [] : [{ path: path(field), message }];
  });
  if (options.partial === true) return found;
  const missing = definition.columns.filter(
    (c) =>
      !(c.identity || c.is_nullable || c.default !== null || c.name === options.parentColumn) &&
      values[c.name] === undefined,
  );
  return [...found, ...missing.map((c) => ({ path: path(c.name), message: 'is required' }))];
}
