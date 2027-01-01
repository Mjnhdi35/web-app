import type { TableDefinition } from '../model/definition.ts';

/** A hidden column is never returned, filtered or sorted on (ADR 0006). */
export function withoutSecrets(table: TableDefinition): TableDefinition {
  return { ...table, columns: table.columns.filter((c) => c.is_hidden !== true) };
}
