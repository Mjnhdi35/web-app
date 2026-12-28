import * as z from '@web-app/zod';
import { matches, storedFilter, type Filter } from '../records/filter.ts';

/**
 * The fixed knowledge about the system tables: their names, the record keys
 * needed to build a definition, and the value types.
 */
export const TABLES = 'sys_tables';
export const COLUMNS = 'sys_columns';
export const CONSTRAINTS = 'sys_constraints';
export const CONSTRAINT_COLUMNS = 'sys_constraint_columns';
export const INDEXES = 'sys_indexes';
export const INDEX_COLUMNS = 'sys_index_columns';
export const RELATIONS = 'sys_relations';
export const SCHEMA_STATE = 'sys_schema_state';
export const SCHEMA_CHANGES = 'sys_schema_changes';
export const SCHEMA_CHANGE_STEPS = 'sys_schema_change_steps';
export const PERMISSIONS = 'sys_permissions';

export const columnTypes = [
  'integer',
  'bigint',
  'decimal',
  'string',
  'text',
  'boolean',
  'date',
  'datetime',
  'uuid',
  'json',
] as const;
export type ColumnType = (typeof columnTypes)[number];

export type Row = Readonly<Record<string, unknown>>;

export interface ColumnModel {
  readonly name: string;
  readonly type: ColumnType;
  readonly length: number | null;
  readonly precision: number | null;
  readonly scale: number | null;
  readonly nullable: boolean;
  /** The value of a record that names none; null when there is no default. */
  readonly default: unknown;
  /** The database numbers the rows. */
  readonly identity: boolean;
  readonly description?: string;
}

export type OnDelete = 'cascade' | 'restrict' | 'set_null' | 'no_action';

export type ConstraintModel =
  | {
      readonly kind: 'primary_key' | 'unique';
      readonly name: string;
      readonly columns: readonly string[];
    }
  | {
      readonly kind: 'foreign_key';
      readonly name: string;
      readonly columns: readonly string[];
      readonly references: { readonly table: string; readonly columns: readonly string[] };
      readonly onDelete: OnDelete;
    }
  | { readonly kind: 'check'; readonly name: string; readonly condition: Filter };

export interface IndexModel {
  readonly name: string;
  readonly unique: boolean;
  readonly columns: readonly { readonly name: string; readonly descending: boolean }[];
}

/** A way from a record to other records, built on foreign keys. */
export type RelationModel =
  | {
      readonly kind: 'many_to_one';
      readonly name: string;
      readonly target: string;
      /** The column of this table that holds the id of the target. */
      readonly column: string;
    }
  | {
      readonly kind: 'one_to_many';
      readonly name: string;
      readonly target: string;
      /** The column of the target that holds the id of this record. */
      readonly targetColumn: string;
    }
  | {
      readonly kind: 'many_to_many';
      readonly name: string;
      readonly target: string;
      /** The junction table, its column for this record and its column for the target. */
      readonly through: string;
      readonly column: string;
      readonly targetColumn: string;
    };

export interface TableDefinition {
  readonly name: string;
  readonly columns: readonly ColumnModel[];
  readonly constraints: readonly ConstraintModel[];
  readonly indexes: readonly IndexModel[];
  readonly relations: readonly RelationModel[];
}

export interface TableModel extends TableDefinition {
  readonly rows: readonly Row[];
}

/** Everything stored about one table, plus the tables and columns its records point to. */
export interface TableRecords {
  readonly table: Row;
  readonly columns: readonly Row[];
  readonly constraints: readonly Row[];
  readonly constraintColumns: readonly Row[];
  readonly indexes: readonly Row[];
  readonly indexColumns: readonly Row[];
  /** Relation records of this table, with the constraints and links they rest on. */
  readonly relations: readonly Row[];
  readonly relationConstraints: readonly Row[];
  readonly relationLinks: readonly Row[];
  readonly referencedTables: readonly Row[];
  readonly referencedColumns: readonly Row[];
}

const nameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const namedRecord = z.object({ id: z.int(), name: nameSchema });
const described = (value: string | null | undefined) =>
  typeof value === 'string' ? { description: value } : {};
const records = z.array(z.record(z.string(), z.unknown()));

const columnRecord = namedRecord.extend({
  position: z.int(),
  type: z.enum(columnTypes, { error: 'unknown type' }),
  length: z.int().min(1).nullish(),
  precision: z.int().min(1).nullish(),
  scale: z.int().min(0).nullish(),
  default_value: z.unknown().optional(),
  nullable: z.boolean({ error: 'nullable must be a boolean' }),
  generation: z.literal('identity').nullish(),
  description: z.string().nullish(),
});
const constraintRecord = namedRecord.extend({
  kind: z.enum(['primary_key', 'unique', 'foreign_key', 'check']),
  referenced_table_id: z.int().nullish(),
  on_delete: z.enum(['cascade', 'restrict', 'set_null', 'no_action']).nullish(),
  condition: z.unknown().optional(),
});
const constraintColumnRecord = z.object({
  constraint_id: z.int(),
  column_id: z.int(),
  referenced_column_id: z.int().nullish(),
  position: z.int(),
});
const indexRecord = namedRecord.extend({ is_unique: z.boolean() });
const indexColumnRecord = z.object({
  index_id: z.int(),
  column_id: z.int(),
  position: z.int(),
  descending: z.boolean(),
});

const relationRecord = z.object({
  name: nameSchema,
  constraint_id: z.int(),
  direction: z.enum(['forward', 'reverse']),
  through_constraint_id: z.int().nullish(),
});
const relatedConstraint = z.object({
  id: z.int(),
  table_id: z.int(),
  referenced_table_id: z.int(),
});

/** Parses, or throws an error that names what was wrong and where. */
function parse<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `${[where, ...issue.path.map(String)].join('.')}: ${issue.message}`,
  );
  throw new Error(problems.join('; '));
}

function byPosition<T extends { position: number }>(items: T[]): T[] {
  return items.toSorted((a, b) => a.position - b.position);
}

function namesById(rows: readonly Row[], where: string): (id: number) => string {
  const names = new Map(
    rows.map((row) => {
      const { id, name } = parse(namedRecord, row, where);
      return [id, name];
    }),
  );
  return (id) => {
    const name = names.get(id);
    if (name === undefined) throw new Error(`${where}: missing record ${String(id)}`);
    return name;
  };
}

/** Turns the records of one table into its definition. */
export function buildTable(source: TableRecords): TableDefinition {
  const { name } = parse(namedRecord, source.table, TABLES);
  const columns = byPosition(
    source.columns.map((row) => parse(columnRecord, row, `${name} column`)),
  );
  const columnName = namesById(source.columns, `${name} column`);
  const targetTable = namesById(source.referencedTables, `${name} referenced table`);
  const targetColumn = namesById(source.referencedColumns, `${name} referenced column`);
  const links = byPosition(
    source.constraintColumns.map((row) => parse(constraintColumnRecord, row, `${name} link`)),
  );
  const indexLinks = byPosition(
    source.indexColumns.map((row) => parse(indexColumnRecord, row, `${name} index column`)),
  );

  const constraints = source.constraints.map((row): ConstraintModel => {
    const record = parse(constraintRecord, row, `${name} constraint`);
    const own = links.filter((link) => link.constraint_id === record.id);
    const names = own.map((link) => columnName(link.column_id));
    if (record.kind === 'check') {
      const condition = parse(storedFilter(columnName), record.condition, record.name);
      return { kind: record.kind, name: record.name, condition };
    }
    if (names.length === 0) throw new Error(`${record.name}: no columns`);
    if (record.kind !== 'foreign_key') {
      return { kind: record.kind, name: record.name, columns: names };
    }
    const target = record.referenced_table_id ?? null;
    if (target === null) throw new Error(`${record.name}: no target`);
    const targets = own.map((link) => {
      const id = link.referenced_column_id ?? null;
      if (id === null) throw new Error(`${record.name}: no target column`);
      return targetColumn(id);
    });
    return {
      kind: record.kind,
      name: record.name,
      columns: names,
      references: { table: targetTable(target), columns: targets },
      onDelete: record.on_delete ?? 'no_action',
    };
  });

  const indexes = source.indexes.map((row): IndexModel => {
    const record = parse(indexRecord, row, `${name} index`);
    const own = indexLinks.filter((link) => link.index_id === record.id);
    if (own.length === 0) throw new Error(`${record.name}: no columns`);
    return {
      name: record.name,
      unique: record.is_unique,
      columns: own.map((link) => ({
        name: columnName(link.column_id),
        descending: link.descending,
      })),
    };
  });

  const relationConstraints = new Map(
    source.relationConstraints.map((row) => {
      const constraint = parse(relatedConstraint, row, `${name} relation constraint`);
      return [constraint.id, constraint];
    }),
  );
  const relationLinks = source.relationLinks.map((row) =>
    parse(constraintColumnRecord, row, `${name} relation link`),
  );
  /** A relation's foreign key, with the one column it starts at. */
  const foreignKey = (id: number) => {
    const constraint = relationConstraints.get(id);
    const link = relationLinks.find((candidate) => candidate.constraint_id === id);
    if (constraint === undefined || link === undefined) {
      throw new Error(`${name}: a relation rests on a missing constraint`);
    }
    return { ...constraint, column: targetColumn(link.column_id) };
  };
  const relations = source.relations.map((row): RelationModel => {
    const record = parse(relationRecord, row, `${name} relation`);
    const key = foreignKey(record.constraint_id);
    if (record.direction === 'forward') {
      const target = targetTable(key.referenced_table_id);
      return { kind: 'many_to_one', name: record.name, target, column: key.column };
    }
    const through = record.through_constraint_id ?? null;
    if (through === null) {
      const target = targetTable(key.table_id);
      return { kind: 'one_to_many', name: record.name, target, targetColumn: key.column };
    }
    const second = foreignKey(through);
    return {
      kind: 'many_to_many',
      name: record.name,
      target: targetTable(second.referenced_table_id),
      through: targetTable(key.table_id),
      column: key.column,
      targetColumn: second.column,
    };
  });

  return {
    name,
    columns: columns.map((column) => ({
      name: column.name,
      type: column.type,
      length: column.length ?? null,
      precision: column.precision ?? null,
      scale: column.scale ?? null,
      nullable: column.nullable,
      default: column.default_value ?? null,
      identity: column.generation === 'identity',
      ...described(column.description),
    })),
    constraints,
    indexes,
    relations,
  };
}

/** What a value of this column may be, apart from being missing. */
export function valueSchema(column: Pick<ColumnModel, 'type' | 'length'>): z.ZodType {
  switch (column.type) {
    case 'integer':
      return z.int32();
    case 'bigint':
      return z.int();
    case 'decimal':
      return z.number();
    case 'date':
      return z.iso.date();
    case 'uuid':
      return z.uuid();
    case 'string':
      return column.length === null ? z.string() : z.string().max(column.length);
    case 'text':
      return z.string();
    case 'boolean':
      return z.boolean();
    case 'json':
      return z.json();
    case 'datetime':
      return z.iso.datetime({ offset: true });
  }
}

/** The shape a record of this table must have: its columns and nothing else. */
function recordSchema(table: TableDefinition): z.ZodType {
  const shape = table.columns.map((column) => {
    const value = valueSchema(column);
    return [column.name, column.nullable ? value.nullish() : value] as const;
  });
  return z.strictObject(Object.fromEntries(shape), {
    error: (issue) =>
      issue.code === 'unrecognized_keys' ? `unknown key ${issue.keys.join(', ')}` : undefined,
  });
}

/** The values of several columns as one comparable text; null when any is missing. */
function keyOf(row: Row, columns: readonly string[]): string | null {
  const values = columns.map((column) => row[column] ?? null);
  return values.includes(null) ? null : JSON.stringify(values);
}

/** Applies the rules the database will apply, so a bad record is refused before it gets there. */
function checkRecords(table: TableModel, tables: ReadonlyMap<string, TableModel>): void {
  const schema = recordSchema(table);
  for (const row of table.rows) parse(schema, row, table.name);
  for (const constraint of table.constraints) {
    switch (constraint.kind) {
      case 'check':
        if (table.rows.some((row) => matches(constraint.condition, row) === false)) {
          throw new Error(`${constraint.name}: check failed`);
        }
        break;
      case 'primary_key':
      case 'unique': {
        const keys = table.rows.map((row) => keyOf(row, constraint.columns));
        const present = keys.filter((key) => key !== null);
        if (new Set(present).size !== present.length) {
          throw new Error(`${constraint.name}: duplicate value`);
        }
        break;
      }
      case 'foreign_key': {
        const target = tables.get(constraint.references.table);
        const known = new Set(target?.rows.map((row) => keyOf(row, constraint.references.columns)));
        for (const row of table.rows) {
          const key = keyOf(row, constraint.columns);
          if (key !== null && !known.has(key)) {
            throw new Error(`${constraint.name}: missing reference ${key}`);
          }
        }
        break;
      }
    }
  }
}

/** Builds the tables from their own records, then checks every record against the result. */
export function parseSchema(input: unknown): TableModel[] {
  const source = parse(z.record(z.string(), z.unknown()), input, 'definitions');
  const rowsOf = (table: string) => parse(records, source[table], table);
  const tableRows = rowsOf(TABLES);
  const columns = rowsOf(COLUMNS);
  const constraints = rowsOf(CONSTRAINTS);
  const links = rowsOf(CONSTRAINT_COLUMNS);
  const indexes = rowsOf(INDEXES);
  const indexLinks = rowsOf(INDEX_COLUMNS);

  const tables = tableRows.map((table): TableModel => {
    const own = (rows: Row[]) => rows.filter((row) => row['table_id'] === table['id']);
    const ownedBy = (rows: Row[], key: string, owners: Row[]) => {
      const ids = new Set(owners.map((owner) => owner['id']));
      return rows.filter((row) => ids.has(row[key]));
    };
    const ownConstraints = own(constraints);
    const ownIndexes = own(indexes);
    const definition = buildTable({
      table,
      columns: own(columns),
      constraints: ownConstraints,
      constraintColumns: ownedBy(links, 'constraint_id', ownConstraints),
      indexes: ownIndexes,
      indexColumns: ownedBy(indexLinks, 'index_id', ownIndexes),
      // System tables have foreign keys but no named relations.
      relations: [],
      relationConstraints: [],
      relationLinks: [],
      referencedTables: tableRows,
      referencedColumns: columns,
    });
    return { ...definition, rows: rowsOf(definition.name) };
  });
  const byName = new Map(tables.map((table) => [table.name, table]));
  for (const table of tables) checkRecords(table, byName);
  return tables;
}
