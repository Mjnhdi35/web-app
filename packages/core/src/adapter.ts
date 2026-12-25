import type { TableDefinition, TableModel } from './schema.ts';

/** What the core asks of a database (ADR 0005). An operation is added with its first caller. */
export interface Adapter {
  /** Returns false, and changes nothing, when the system tables already exist. */
  createSystemTables(tables: readonly TableModel[]): Promise<boolean>;
  loadTable(name: string): Promise<TableDefinition | undefined>;
  close(): Promise<void>;
}
