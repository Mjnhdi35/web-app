import { CHECKS, FIELDS, INDEXES, names, RELATIONS } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import type { Site } from '../site.ts';
import { idOf } from '../stored-fields.ts';
import { idIn } from '../stored-indexes.ts';
import { relatedTo } from '../stored-relations.ts';
import { verdict, type Kind } from './kind.ts';

/** Removes what describes the constraint. Returns the tables a relation tied to this one. */
async function forget({ writer, system }: Site, name: string): Promise<number[]> {
  const id = idIn(name);
  if (name === names.foreignKey(id)) {
    const related = await relatedTo(writer, await writer.find(RELATIONS, { id }));
    await writer.remove(RELATIONS, { id });
    return related;
  }
  if (name === names.check(id)) await writer.remove(CHECKS, { id });
  else if (name === names.uniqueField(id)) {
    await writer.update(system(FIELDS), { id }, { is_unique: false });
  } else await writer.remove(INDEXES, { id });
  return [];
}

export const dropConstraint: Kind<'drop_constraint'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const constraint = table.constraints.get(change.constraint);
    if (constraint === undefined) {
      throw new SchemaError(`${change.table}: no constraint ${change.constraint}`);
    }
    if (constraint.kind === 'primary_key') {
      throw new SchemaError(`${change.table}: the primary key cannot be dropped`);
    }
    table.constraints.delete(change.constraint);
    return verdict();
  },

  async apply(site, change) {
    const tableId = await idOf(site.writer, change.table);
    const related = await forget(site, change.constraint);
    await site.writer.dropConstraint(change.table, change.constraint);
    return [tableId, ...related];
  },
};
