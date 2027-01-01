import { LINKS } from '../../metadata/system-tables.ts';
import { SchemaError } from '../../model/errors.ts';
import { columnIn, requireFreeName, type DraftConstraint, type DraftTable } from '../draft.ts';
import { idOf } from '../stored-fields.ts';
import { relationOn } from '../stored-relations.ts';
import { verdict, type Kind } from './kind.ts';

function foreignKeyOn(table: DraftTable, tableName: string, name: string): DraftConstraint {
  const column = columnIn(table, tableName, name);
  const found = [...table.constraints.values()].find(
    (c) => c.kind === 'foreign_key' && c.columns[0] === column,
  );
  if (found === undefined) {
    throw new SchemaError(`${tableName}.${name}: the column has no relation`);
  }
  return found;
}

const pointsAt = ({ target }: DraftConstraint, table: DraftTable): boolean =>
  typeof target === 'string' ? target === table.origin : target === table;

export const addManyToMany: Kind<'add_many_to_many'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const through = await draft.existing(change.through);
    if (!pointsAt(foreignKeyOn(through, change.through, change.column), table)) {
      throw new SchemaError(`${change.through}.${change.column} does not refer to ${change.table}`);
    }
    const second = foreignKeyOn(through, change.through, change.targetColumn);
    requireFreeName(table, change.table, change.name);
    table.relations.add(change.name);
    if (change.reverseName !== undefined) {
      const target =
        typeof second.target === 'string' ? await draft.existing(second.target) : second.target;
      if (target === undefined) throw new SchemaError(`${change.through}: no target`);
      requireFreeName(target, change.through, change.reverseName);
      target.relations.add(change.reverseName);
    }
    return verdict();
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const throughId = await idOf(writer, change.through);
    const first = await relationOn(writer, throughId, change.column);
    const second = await relationOn(writer, throughId, change.targetColumn);
    await writer.insert(system(LINKS), {
      source_relation_id: first.id,
      target_relation_id: second.id,
      name: change.name,
    });
    if (change.reverseName === undefined) return [tableId];
    await writer.insert(system(LINKS), {
      source_relation_id: second.id,
      target_relation_id: first.id,
      name: change.reverseName,
    });
    return [tableId, second.target];
  },
};
