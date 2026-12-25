import type { TableDefinition } from './schema.ts';

export interface LoadedTable {
  readonly definition: TableDefinition;
  readonly version: string;
}

/** What the core asks of a database (ADR 0005). An operation is added with its first caller. */
export interface Adapter {
  /** Runs the system table migrations not yet applied and returns their names. */
  migrate(): Promise<string[]>;
  /** The definition and its version, read from one snapshot. */
  loadTable(name: string): Promise<LoadedTable | undefined>;
  /** Changes when the definition of the table does; undefined when there is no such table. */
  tableVersion(name: string): Promise<string | undefined>;
  close(): Promise<void>;
}
