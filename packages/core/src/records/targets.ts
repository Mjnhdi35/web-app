/** Which records a write means. */
import { check, z } from '@web-app/validation';
import { narrowed, type Access, type Grant } from '../access/access.ts';
import type { RecordId } from '../database/adapter.ts';
import { checkValues } from '../model/column-types.ts';
import { condition } from '../model/condition.ts';
import type { IdType, TableDefinition } from '../model/definition.ts';
import { ValidationError } from '../model/errors.ts';
import {
  countConditions,
  MAX_CONDITIONS,
  tooManyConditions,
  type Filter,
} from '../model/filter.ts';

export const MAX_RECORDS = 1000;

export type Target = { readonly ids: readonly RecordId[] } | { readonly filter: Filter };

/** `expected` holds what the caller last read; the update is refused when it has changed. */
export type UpdateTarget = Target & { readonly expected?: unknown };

const targetSchema = z.union([
  z.strictObject({
    ids: z
      .array(z.union([z.int(), z.uuid()]))
      .min(1)
      .max(MAX_RECORDS),
  }),
  z.strictObject({ filter: condition }),
]);

export const identifiedBy = (definition: TableDefinition): IdType =>
  definition.columns.some((c) => c.identity && c.type === 'uuid') ? 'uuid' : 'integer';

function filterOf(definition: TableDefinition, target: Target): Filter {
  const parsed = check(targetSchema, target);
  if (!parsed.ok) {
    throw new ValidationError([], 'give the ids of the records, or a filter');
  }
  if ('ids' in parsed.value) {
    const { ids } = parsed.value;
    const type = identifiedBy(definition);
    if (ids.some((id) => (typeof id === 'string') !== (type === 'uuid'))) {
      throw new ValidationError([], `the ids of ${definition.name} are of type ${type}`);
    }
    return { column: 'id', op: 'in', value: ids };
  }
  if (countConditions(parsed.value.filter) > MAX_CONDITIONS) {
    throw new ValidationError([], tooManyConditions);
  }
  checkValues(parsed.value.filter, (name) => {
    const column = definition.columns.find((c) => c.name === name);
    if (column === undefined) throw new ValidationError([{ path: name, message: 'no such field' }]);
    return column;
  });
  return parsed.value.filter;
}

/**
 * The records an update or delete may touch. A filter of the caller tells which records
 * hold a value, so it needs read access and stays within what may be read.
 */
export async function targeted(
  definition: TableDefinition,
  target: Target,
  grant: Grant,
  access: Access,
): Promise<Filter> {
  const read = 'filter' in target ? await access(definition, 'read') : undefined;
  const asked = filterOf(read ? narrowed(definition, read) : definition, target);
  const parts = [asked, grant.filter, read?.filter].filter((part) => part !== undefined);
  return { and: parts };
}
