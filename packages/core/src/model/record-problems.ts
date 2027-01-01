import { fits, ruleProblem } from '@web-app/validation';
import type { Row, TableDefinition } from './definition.ts';
import type { FieldError } from './errors.ts';
import { namesOf } from './names.ts';

/** Problems with the values of one record; `partial` for an update. */
export function problems(
  definition: TableDefinition,
  values: Row,
  path: (field: string) => string,
  { partial = false, parentColumn = '' } = {},
): FieldError[] {
  const found: FieldError[] = [];
  const report = (field: string, message: string) => found.push({ path: path(field), message });
  for (const [field, value] of Object.entries(values)) {
    const column = namesOf(definition).columns.get(field);
    if (column === undefined) report(field, 'no such field');
    else if (column.identity && column.type !== 'uuid') report(field, 'is set by the database');
    else if (column.identity && partial) report(field, 'cannot be changed');
    else if (column.auto !== undefined) report(field, 'is set by the server');
    else if (field === parentColumn) report(field, 'is set by the relation');
    else if (value === null) {
      if (!column.is_nullable) report(field, 'may not be empty');
    } else if (!fits(column, value)) {
      const limit = column.length === null ? '' : ` of at most ${String(column.length)} characters`;
      report(field, `must be of type ${column.type}${limit}`);
    } else {
      const refusal = ruleProblem(column, value);
      if (refusal !== undefined) report(field, refusal);
    }
  }
  if (!partial) {
    for (const c of definition.columns) {
      const supplied = c.identity || c.is_nullable || c.default !== null || c.name === parentColumn;
      if (!supplied && values[c.name] === undefined) report(c.name, 'is required');
    }
  }
  return found;
}
