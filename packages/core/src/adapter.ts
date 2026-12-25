import type { TableDefinition } from './schema.ts';

/** What the core asks of a database (ADR 0005). An operation is added with its first caller. */
export interface Adapter {
  /** Runs the system table migrations not yet applied and returns their names. */
  migrate(): Promise<string[]>;
  loadTable(name: string): Promise<TableDefinition | undefined>;
  close(): Promise<void>;
}
