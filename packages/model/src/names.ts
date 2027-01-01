/**
 * The fields and relations of a definition by name. Built on first use and kept as long as
 * the definition is, so a definition is never changed in place.
 */
import type { ColumnModel, RelationModel, TableDefinition } from './definition.ts';

export interface Names {
  readonly columns: ReadonlyMap<string, ColumnModel>;
  readonly relations: ReadonlyMap<string, RelationModel>;
}

const known = new WeakMap<TableDefinition, Names>();

export function namesOf(table: TableDefinition): Names {
  let names = known.get(table);
  if (names === undefined) {
    names = {
      columns: new Map(table.columns.map((column) => [column.name, column])),
      relations: new Map(table.relations.map((relation) => [relation.name, relation])),
    };
    known.set(table, names);
  }
  return names;
}
