/** Refuses an update of a record that changed since the caller read it. */
import { check, z } from '@web-app/validation';
import { narrowed, type Access } from '../access/access.ts';
import type { RecordWriter } from '../database/adapter.ts';
import { checkValues } from '../model/column-types.ts';
import type { ColumnModel, TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError, type FieldError } from '../model/errors.ts';
import type { Filter } from '../model/filter.ts';
import type { Target } from './targets.ts';

const object = z.record(z.string(), z.unknown());

/** Whether a record still holds a value in the form the API gave it. */
function holds(column: ColumnModel, value: unknown): Filter {
  const { name, type } = column;
  if (value === null) return { column: name, op: 'is_null', value: true };
  const given = type === 'json' ? JSON.stringify(value) : value;
  if (typeof given !== 'string' && typeof given !== 'number' && typeof given !== 'boolean') {
    throw new ValidationError([{ path: name, message: `must be of type ${type}` }]);
  }
  const equal = { column: name, op: 'eq', value: given } as const;
  checkValues(equal, () => column);
  if (type !== 'datetime' || typeof given !== 'string') return equal;
  // A time is read to the millisecond, and the database may hold more.
  const from = new Date(given);
  return {
    and: [
      { column: name, op: 'gte', value: from.toISOString() },
      { column: name, op: 'lt', value: new Date(from.getTime() + 1).toISOString() },
    ],
  };
}

/** Names the fields that changed since they were read; a record that is gone is no conflict. */
export async function refuseChanged(
  writer: RecordWriter,
  definition: TableDefinition,
  filter: Filter,
  held: ReadonlyMap<string, Filter>,
): Promise<void> {
  if ((await writer.matching(definition, filter)).length === 0) return;
  const fields: FieldError[] = [];
  for (const [path, condition] of held) {
    const same = await writer.matching(definition, { and: [filter, condition] });
    if (same.length === 0) fields.push({ path, message: 'was changed since it was read' });
  }
  throw new SchemaError('the record was changed since it was read', 'conflict', fields);
}

/** One condition per expected field. They tell what a record holds, so they need read access. */
export async function unchanged(
  definition: TableDefinition,
  target: Target,
  expected: unknown,
  access: Access,
): Promise<{ readable: Filter[]; held: Map<string, Filter> }> {
  const parsed = check(object, expected);
  if (!parsed.ok || !('ids' in target) || target.ids.length !== 1) {
    throw new ValidationError([], 'give the expected fields with the id of one record');
  }
  const read = await access(definition, 'read');
  const { columns } = narrowed(definition, read);
  const held = new Map<string, Filter>();
  for (const [name, value] of Object.entries(parsed.value)) {
    const column = columns.find((c) => c.name === name);
    if (column === undefined) {
      throw new ValidationError([{ path: name, message: 'no such field' }]);
    }
    held.set(name, holds(column, value));
  }
  return { readable: read.filter === undefined ? [] : [read.filter], held };
}
