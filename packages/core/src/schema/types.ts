import { describeProblems, parse as parseOr, z } from '@web-app/validation';
import { matches, storedFilter, type Filter } from '../records/filter.ts';

/**
 * The fixed knowledge about the system tables: their names, the record keys
 * needed to build a definition, and the value types.
 */
export const TABLES = 'sys_tables';
export const FIELDS = 'sys_fields';
export const FIELD_OPTIONS = 'sys_field_options';
export const RELATIONS = 'sys_relations';
export const LINKS = 'sys_links';
export const INDEXES = 'sys_indexes';
export const INDEX_FIELDS = 'sys_index_fields';
export const CHECKS = 'sys_checks';
export const CHANGES = 'sys_changes';
export const CHANGE_STEPS = 'sys_change_steps';
export const PERMISSIONS = 'sys_permissions';
export const PERMISSION_FIELDS = 'sys_permission_fields';
export const ENDPOINTS = 'sys_endpoints';
export const ENDPOINT_METHODS = 'sys_endpoint_methods';
export const ENDPOINT_FIELDS = 'sys_endpoint_fields';
export const ENDPOINT_ROLES = 'sys_endpoint_roles';

/** The `id` column has no field record; a stored filter names it by this id. */
export const ID_FIELD = 0;

/**
 * Names of constraints and indexes come from the ids of the records that describe them, so
 * they are not stored, and no rename can make two collide.
 */
export const names = {
  primaryKey: (tableId: number) => `sys_t${String(tableId)}_pkey`,
  uniqueField: (fieldId: number) => `sys_f${String(fieldId)}_key`,
  indexedField: (fieldId: number) => `sys_f${String(fieldId)}_idx`,
  foreignKey: (relationId: number) => `sys_r${String(relationId)}_fkey`,
  check: (checkId: number) => `sys_c${String(checkId)}_check`,
  index: (indexId: number) => `sys_x${String(indexId)}`,
};

export const columnTypes = [
  'integer',
  'bigint',
  'decimal',
  'float',
  'string',
  'text',
  'boolean',
  'date',
  'datetime',
  'time',
  'uuid',
  'json',
] as const;
export type ColumnType = (typeof columnTypes)[number];

export const formats = ['email', 'slug'] as const;
export type Format = (typeof formats)[number];

export const widgets = ['text', 'textarea'] as const;
export type Widget = (typeof widgets)[number];

/** Who or when, set by the server on every write (ADR 0021). */
export const autoValues = ['created_at', 'updated_at', 'created_by', 'updated_by'] as const;
export type Auto = (typeof autoValues)[number];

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
  /** Never returned, filtered or sorted on. */
  readonly hidden?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly format?: Format;
  /** The only texts the column takes. */
  readonly choices?: readonly string[];
  /** The name people see. */
  readonly label?: string;
  /** How a form asks for the text. */
  readonly widget?: Widget;
  readonly auto?: Auto;
  /** Made by a migration, so it changes only through one. */
  readonly system?: boolean;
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

/** Everything stored about one table, and what its records point to. */
export interface TableRecords {
  readonly table: Row;
  readonly fields: readonly Row[];
  readonly options: readonly Row[];
  /** Relations that start at a field of this table. */
  readonly relations: readonly Row[];
  /** Relations that point at this table. */
  readonly incoming: readonly Row[];
  /** Links whose near side points at this table, and the relations of their far side. */
  readonly links: readonly Row[];
  readonly farRelations: readonly Row[];
  readonly indexes: readonly Row[];
  readonly indexFields: readonly Row[];
  readonly checks: readonly Row[];
  /** The fields and tables that the relations of others name. */
  readonly otherFields: readonly Row[];
  readonly otherTables: readonly Row[];
}

const nameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const namedRecord = z.object({ id: z.int(), name: nameSchema });
const described = (value: string | null | undefined) =>
  typeof value === 'string' ? { description: value } : {};
const records = z.array(z.record(z.string(), z.unknown()));

const fieldRecord = namedRecord.extend({
  table_id: z.int(),
  position: z.int(),
  type: z.enum(columnTypes, { error: 'unknown type' }),
  nullable: z.boolean({ error: 'nullable must be a boolean' }),
  is_unique: z.boolean(),
  is_indexed: z.boolean(),
  is_system: z.boolean(),
  hidden: z.boolean(),
  description: z.string().nullish(),
});
const size = z.int().min(0);
const optionRecord = z.discriminatedUnion('key', [
  z.object({ field_id: z.int(), key: z.enum(['length', 'precision', 'scale']), value: size }),
  z.object({ field_id: z.int(), key: z.literal('default'), value: z.unknown() }),
  z.object({ field_id: z.int(), key: z.enum(['min', 'max']), value: z.number() }),
  z.object({ field_id: z.int(), key: z.literal('format'), value: z.enum(formats) }),
  z.object({ field_id: z.int(), key: z.literal('choices'), value: z.array(z.string()).min(1) }),
  z.object({ field_id: z.int(), key: z.literal('label'), value: z.string() }),
  z.object({ field_id: z.int(), key: z.literal('widget'), value: z.enum(widgets) }),
  z.object({ field_id: z.int(), key: z.literal('auto'), value: z.enum(autoValues) }),
]);
const relationRecord = z.object({
  id: z.int(),
  field_id: z.int(),
  target_table_id: z.int(),
  name: nameSchema.nullish(),
  reverse_name: nameSchema.nullish(),
  on_delete: z.enum(['cascade', 'restrict', 'set_null', 'no_action']),
});
const linkRecord = z.object({
  near_relation_id: z.int(),
  far_relation_id: z.int(),
  name: nameSchema,
});
const indexRecord = z.object({ id: z.int(), is_unique: z.boolean() });
const indexFieldRecord = z.object({
  index_id: z.int(),
  field_id: z.int().nullish(),
  position: z.int(),
  descending: z.boolean(),
});
const checkRecord = z.object({ id: z.int(), condition: z.unknown() });

/** Parses, or throws an error that names what was wrong and where. */
function parse<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  return parseOr(schema, value, (problems) => new Error(describeProblems(problems, where)));
}

function byPosition<T extends { position: number }>(items: T[]): T[] {
  return items.toSorted((a, b) => a.position - b.position);
}

/** The value of each record under its id; an unknown id is a fault in the records. */
function byId<T extends { id: number }>(items: readonly T[], where: string): (id: number) => T {
  const known = new Map(items.map((item) => [item.id, item]));
  return (id) => {
    const found = known.get(id);
    if (found === undefined) throw new Error(`${where}: missing record ${String(id)}`);
    return found;
  };
}

const idColumn: ColumnModel = {
  name: 'id',
  type: 'integer',
  length: null,
  precision: null,
  scale: null,
  nullable: false,
  default: null,
  identity: true,
};

/** Turns the records of one table into its definition. */
export function buildTable(source: TableRecords): TableDefinition {
  const { id: tableId, name } = parse(namedRecord, source.table, TABLES);
  const fields = byPosition(source.fields.map((row) => parse(fieldRecord, row, `${name} field`)));
  const field = byId(fields, `${name} field`);
  const columnName = (id: number) => (id === ID_FIELD ? idColumn.name : field(id).name);
  const options = source.options.map((row) => parse(optionRecord, row, `${name} option`));
  const columns = fields.map((own): ColumnModel => {
    const settings = options.filter((option) => option.field_id === own.id);
    const sizeOf = (key: 'length' | 'precision' | 'scale'): number | null => {
      const found = settings.find((option) => option.key === key);
      return found === undefined ? null : parse(size, found.value, `${name}.${own.name}.${key}`);
    };
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- each value was checked against its key
    const extras = Object.fromEntries(
      settings
        .filter((option) => !['length', 'precision', 'scale', 'default'].includes(option.key))
        .map((option) => [option.key, option.value]),
    ) as Pick<ColumnModel, 'min' | 'max' | 'format' | 'choices' | 'label' | 'widget' | 'auto'>;
    return {
      ...extras,
      name: own.name,
      type: own.type,
      length: sizeOf('length'),
      precision: sizeOf('precision'),
      scale: sizeOf('scale'),
      nullable: own.nullable,
      default: settings.find((option) => option.key === 'default')?.value ?? null,
      identity: false,
      ...(own.hidden ? { hidden: true } : {}),
      ...(own.is_system ? { system: true } : {}),
      ...described(own.description),
    };
  });

  const otherTables = byId(
    [source.table, ...source.otherTables].map((row) => parse(namedRecord, row, `${name} other`)),
    `${name} referenced table`,
  );
  const otherFields = byId(
    [...source.fields, ...source.otherFields].map((row) =>
      parse(namedRecord.extend({ table_id: z.int() }), row, `${name} other field`),
    ),
    `${name} referenced field`,
  );
  const relationsOf = (rows: readonly Row[]) =>
    rows
      .map((row) => parse(relationRecord, row, `${name} relation`))
      .toSorted((a, b) => a.id - b.id);
  const outgoing = relationsOf(source.relations);
  const incoming = relationsOf(source.incoming);

  const indexFields = byPosition(
    source.indexFields.map((row) => parse(indexFieldRecord, row, `${name} index field`)),
  );
  const wide = source.indexes.map((row) => {
    const record = parse(indexRecord, row, `${name} index`);
    const own = indexFields
      .filter((part) => part.index_id === record.id)
      .map((part) => ({
        name: columnName(part.field_id ?? ID_FIELD),
        descending: part.descending,
      }));
    if (own.length === 0) throw new Error(`${names.index(record.id)}: no columns`);
    return { name: names.index(record.id), unique: record.is_unique, columns: own };
  });

  const constraints: ConstraintModel[] = [
    { kind: 'primary_key', name: names.primaryKey(tableId), columns: [idColumn.name] },
    ...fields
      .filter((own) => own.is_unique)
      .map((own): ConstraintModel => ({
        kind: 'unique',
        name: names.uniqueField(own.id),
        columns: [own.name],
      })),
    ...wide
      .filter((index) => index.unique)
      .map((index): ConstraintModel => ({
        kind: 'unique',
        name: index.name,
        columns: index.columns.map((column) => column.name),
      })),
    ...outgoing.map((relation): ConstraintModel => ({
      kind: 'foreign_key',
      name: names.foreignKey(relation.id),
      columns: [columnName(relation.field_id)],
      references: { table: otherTables(relation.target_table_id).name, columns: [idColumn.name] },
      onDelete: relation.on_delete,
    })),
    ...source.checks.map((row): ConstraintModel => {
      const record = parse(checkRecord, row, `${name} check`);
      const checkName = names.check(record.id);
      const condition = parse(storedFilter(columnName), record.condition, checkName);
      return { kind: 'check', name: checkName, condition };
    }),
  ];

  const indexes: IndexModel[] = [
    ...fields
      .filter((own) => own.is_indexed)
      .map((own) => ({
        name: names.indexedField(own.id),
        unique: false,
        columns: [{ name: own.name, descending: false }],
      })),
    ...wide.filter((index) => !index.unique),
  ];

  const relations: RelationModel[] = [];
  for (const relation of outgoing) {
    if (typeof relation.name !== 'string') continue;
    relations.push({
      kind: 'many_to_one',
      name: relation.name,
      target: otherTables(relation.target_table_id).name,
      column: columnName(relation.field_id),
    });
  }
  for (const relation of incoming) {
    if (typeof relation.reverse_name !== 'string') continue;
    const from = otherFields(relation.field_id);
    relations.push({
      kind: 'one_to_many',
      name: relation.reverse_name,
      target: otherTables(from.table_id).name,
      targetColumn: from.name,
    });
  }
  const near = byId(incoming, `${name} link`);
  const far = byId(relationsOf(source.farRelations), `${name} link`);
  for (const row of source.links) {
    const link = parse(linkRecord, row, `${name} link`);
    const first = otherFields(near(link.near_relation_id).field_id);
    const second = far(link.far_relation_id);
    relations.push({
      kind: 'many_to_many',
      name: link.name,
      target: otherTables(second.target_table_id).name,
      through: otherTables(first.table_id).name,
      column: first.name,
      targetColumn: otherFields(second.field_id).name,
    });
  }

  return { name, columns: [idColumn, ...columns], constraints, indexes, relations };
}

// PostgreSQL has no year 0000, which ISO 8601 allows.
const hasYear = (text: string) => !text.startsWith('0000');

/** What a value of this column may be, apart from being missing. */
export function valueSchema(column: Pick<ColumnModel, 'type' | 'length'>): z.ZodType {
  switch (column.type) {
    case 'integer':
      return z.int32();
    case 'bigint':
      return z.int();
    case 'decimal':
    case 'float':
      // Zod refuses infinity and NaN, which JSON cannot carry.
      return z.number();
    case 'date':
      return z.iso.date().refine(hasYear);
    case 'time':
      return z.iso.time();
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
      return z.iso.datetime({ offset: true }).refine(hasYear);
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
  const fields = rowsOf(FIELDS);
  const options = rowsOf(FIELD_OPTIONS);
  const relations = rowsOf(RELATIONS);
  const links = rowsOf(LINKS);
  const indexes = rowsOf(INDEXES);
  const indexFields = rowsOf(INDEX_FIELDS);
  const checks = rowsOf(CHECKS);

  const tables = tableRows.map((table): TableModel => {
    const own = (rows: Row[]) => rows.filter((row) => row['table_id'] === table['id']);
    const among = (rows: Row[], key: string, owners: Row[], of = 'id') => {
      const ids = new Set(owners.map((owner) => owner[of]));
      return rows.filter((row) => ids.has(row[key]));
    };
    const ownFields = own(fields);
    const ownIndexes = own(indexes);
    const outgoing = among(relations, 'field_id', ownFields);
    const incoming = relations.filter((row) => row['target_table_id'] === table['id']);
    const ownLinks = among(links, 'near_relation_id', incoming);
    const farRelations = among(relations, 'id', ownLinks, 'far_relation_id');
    const otherFields = among(fields, 'id', [...incoming, ...farRelations], 'field_id');
    const definition = buildTable({
      table,
      fields: ownFields,
      options: among(options, 'field_id', ownFields),
      relations: outgoing,
      incoming,
      links: ownLinks,
      farRelations,
      indexes: ownIndexes,
      indexFields: among(indexFields, 'index_id', ownIndexes),
      checks: own(checks),
      otherFields,
      otherTables: [
        ...among(tableRows, 'id', [...outgoing, ...farRelations], 'target_table_id'),
        ...among(tableRows, 'id', otherFields, 'table_id'),
      ].filter((row, index, all) => all.indexOf(row) === index && row !== table),
    });
    return { ...definition, rows: rowsOf(definition.name) };
  });
  const byName = new Map(tables.map((table) => [table.name, table]));
  for (const table of tables) checkRecords(table, byName);
  return tables;
}
