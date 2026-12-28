import type { TableDefinition } from '../schema/types.ts';

/** A digest in a system table. It is never returned, filtered or sorted on (ADR 0006). */
export function withoutSecrets(table: TableDefinition): TableDefinition {
  if (!table.name.startsWith('sys_')) return table;
  return { ...table, columns: table.columns.filter((c) => !/_(hash|digest)$/.test(c.name)) };
}
