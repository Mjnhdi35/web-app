/** What a caller may do with a table (ADR 0011). */
import type { Filter } from '../records/filter.ts';
import type { TableDefinition } from '../schema/types.ts';

export const actions = ['read', 'create', 'update', 'delete'] as const;
export type Action = (typeof actions)[number];

export interface Grant {
  /** The records reached; all when undefined. */
  readonly filter: Filter | undefined;
  /** The names of the columns reached besides `id`; all when undefined. */
  readonly fields: ReadonlySet<string> | undefined;
}

/** Rejects with a `forbidden` error when the action is not granted. */
export type Access = (table: TableDefinition, action: Action) => Promise<Grant>;

/** The administrator's access. */
export const everything: Access = () => Promise.resolve({ filter: undefined, fields: undefined });

/** The table without the columns the grant leaves out. */
export function narrowed(table: TableDefinition, { fields }: Grant): TableDefinition {
  if (fields === undefined) return table;
  return { ...table, columns: table.columns.filter((c) => c.name === 'id' || fields.has(c.name)) };
}
