import type {
  ColumnModel,
  Condition,
  ConstraintModel,
  Filter,
  IndexModel,
  Row,
  TableDefinition,
} from '@web-app/model';

export interface Capabilities {
  readonly transactions: boolean;
  readonly transactionalSchemaChanges: boolean;
  readonly joins: boolean;
  /** `holdFirst` passes over what another transaction holds, without waiting for it. */
  readonly skipsHeldRecords: boolean;
}

/** Column values that must all match; null matches a missing value. */
export type Where = Readonly<Record<string, string | number | null>>;

/** One consistent view of the definitions and the tables they describe. */
export interface SchemaReader {
  loadTable(name: string): Promise<TableDefinition | undefined>;
  /** Records in the order of their id. */
  find(table: string, where: Where): Promise<Row[]>;
  /** The record with the highest id among those that match. */
  latest(table: string, where: Where): Promise<Row | undefined>;
  /** All records, or those that hold a value in the column. */
  countRows(table: string, column?: string): Promise<number>;
  /** Records beyond the first that repeat the values of the columns. */
  countDuplicates(table: string, columns: readonly string[]): Promise<number>;
  /** Records for which the condition is false. */
  countFailing(table: string, condition: Filter): Promise<number>;
  /** Records whose value in the column is no id of the target table. */
  countOrphans(table: string, column: string, target: string): Promise<number>;
  /** Values that the new type refuses, and, when there are none, values it would alter. */
  countConversions(
    table: string,
    column: string,
    to: ColumnModel,
  ): Promise<{ readonly invalid: number; readonly lossy: number }>;
}

export interface SchemaWriter extends SchemaReader, RevisionWriter {
  /** Keeps other writes out of these tables until the change ends; unknown names are skipped. */
  lockTables(names: readonly string[]): Promise<void>;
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
  alterColumn(table: string, from: ColumnModel, to: ColumnModel): Promise<void>;
  addConstraint(table: string, constraint: ConstraintModel): Promise<void>;
  dropConstraint(table: string, name: string): Promise<void>;
  createIndex(table: string, index: IndexModel): Promise<void>;
  dropIndex(name: string): Promise<void>;
}

export interface Selection {
  readonly columns: readonly string[];
  readonly condition?: Condition | undefined;
  /** An empty value counts as the greatest: last when ascending, first when descending. */
  readonly sort: readonly { readonly column: string; readonly descending: boolean }[];
  readonly limit: number;
  readonly offset: number;
  /** Only the first so many, by `sort`, of the records that share a value in the column. */
  readonly perValue?: { readonly column: string; readonly limit: number } | undefined;
}

/** Reads of records that all see the database at the same moment. */
export interface RecordReader {
  /** Dates and times come back as ISO text. */
  select(table: TableDefinition, selection: Selection): Promise<Row[]>;
  /** How many records meet the condition; all of them without one. */
  count(table: TableDefinition, condition?: Condition): Promise<number>;
}

/** A number or a UUID, as the table says (ADR 0030). */
export type RecordId = string | number;

/** What a transaction does that changes definitions, permissions or endpoints. */
export interface RevisionWriter {
  /** Called last: from then on other changes of this kind wait for the end of this one. */
  raiseRevision(): Promise<void>;
}

/** Changes to the records of one table, inside one transaction. */
export interface RecordWriter extends RevisionWriter {
  /** For a table with numbers as ids: returns the one the database gave the record. */
  insert(table: TableDefinition, record: Row): Promise<number>;
  /**
   * Returns the numbers the database gave, in the order of the rows; for a table identified by
   * UUIDs the rows bring their ids, and what is returned is in no order. A column a row leaves
   * out takes its default. An `AdapterError` thrown here names the refused row.
   */
  insertMany(table: TableDefinition, rows: readonly Row[]): Promise<RecordId[]>;
  /** Return the ids of the records touched. */
  update(table: TableDefinition, filter: Filter, values: Row): Promise<RecordId[]>;
  delete(table: TableDefinition, filter: Filter): Promise<RecordId[]>;
  /** The ids of the records that match, as this transaction has left them. */
  matching(table: TableDefinition, filter: Filter): Promise<RecordId[]>;
  /**
   * The matching record with the lowest value in `by`, which nobody else can hold or change until
   * this transaction ends. Records that another one holds are passed over.
   */
  holdFirst(table: TableDefinition, filter: Filter, by: string): Promise<Row | undefined>;
}

/** What the core asks of a database (ADR 0005). An operation is added with its first caller. */
export interface Adapter {
  readonly capabilities: Capabilities;
  /** Runs the system table migrations not yet applied and returns their names. */
  migrate(): Promise<string[]>;
  /** The names of the migrations not yet applied. Reads only. */
  pendingMigrations(): Promise<string[]>;
  loadTable(name: string): Promise<TableDefinition | undefined>;
  /** Another number after each change of definitions, permissions or endpoints (ADR 0022). */
  revision(): Promise<number>;
  readSchema<T>(work: (reader: SchemaReader) => Promise<T>): Promise<T>;
  /** One transaction, holding the lock that lets one schema change run across all instances. */
  changeSchema<T>(work: (writer: SchemaWriter) => Promise<T>): Promise<T>;
  readRecords<T>(work: (reader: RecordReader) => Promise<T>): Promise<T>;
  writeRecords<T>(work: (writer: RecordWriter) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
