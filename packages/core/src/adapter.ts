import type { ColumnModel, Row, TableDefinition } from './schema.ts';

export interface LoadedTable {
  readonly definition: TableDefinition;
  readonly version: string;
}

export interface Capabilities {
  readonly transactions: boolean;
  readonly transactionalSchemaChanges: boolean;
  readonly joins: boolean;
}

/** Column values that must all match; null matches a missing value. */
export type Where = Readonly<Record<string, string | number | null>>;

/** One consistent view of the definitions and the tables they describe. */
export interface SchemaReader {
  loadTable(name: string): Promise<TableDefinition | undefined>;
  /** Records in the order of their id. */
  find(table: string, where: Where): Promise<Row[]>;
  /** All records, or those that hold a value in the column. */
  countRows(table: string, column?: string): Promise<number>;
}

export interface SchemaWriter extends SchemaReader {
  /** Returns the id the database gave the record. */
  insert(table: TableDefinition, record: Row): Promise<number>;
  update(table: TableDefinition, where: Where, values: Row): Promise<void>;
  remove(table: string, where: Where): Promise<void>;
  createTable(name: string, columns: readonly ColumnModel[], primaryKey: string): Promise<void>;
  renameTable(from: string, to: string): Promise<void>;
  dropTable(name: string): Promise<void>;
  addColumn(table: string, column: ColumnModel): Promise<void>;
  renameColumn(table: string, from: string, to: string): Promise<void>;
  dropColumn(table: string, column: string): Promise<void>;
}

/** What the core asks of a database (ADR 0005). An operation is added with its first caller. */
export interface Adapter {
  readonly capabilities: Capabilities;
  /** Runs the system table migrations not yet applied and returns their names. */
  migrate(): Promise<string[]>;
  /** The definition and its version, read from one snapshot. */
  loadTable(name: string): Promise<LoadedTable | undefined>;
  /** Changes when the definition of the table does; undefined when there is no such table. */
  tableVersion(name: string): Promise<string | undefined>;
  readSchema<T>(work: (reader: SchemaReader) => Promise<T>): Promise<T>;
  /** One transaction, holding the lock that lets one schema change run across all instances. */
  changeSchema<T>(work: (writer: SchemaWriter) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
