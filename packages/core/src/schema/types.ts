import {
  autoValues,
  columnTypes,
  describeProblems,
  formats,
  idTypes,
  onDeleteActions,
  parse as parseOr,
  sysCheck,
  sysField,
  sysIndex,
  sysIndexField,
  sysManyToMany,
  sysRelation,
  sysTable,
  valueSchema,
  widgets,
  z,
  type Auto,
  type ColumnType,
  type Format,
  type Widget,
} from '@web-app/validation';
import { matches, storedFilter, type Filter } from '../records/filter.ts';

/**
 * The fixed knowledge about the system tables: their names, the record keys
 * needed to build a definition, and the value types.
 */
export const TABLES = 'sys_tables';
export const FIELDS = 'sys_fields';
export const RELATIONS = 'sys_relations';
export const LINKS = 'sys_many_to_many';
export const INDEXES = 'sys_indexes';
export const INDEX_FIELDS = 'sys_index_fields';
export const CHECKS = 'sys_checks';
export const CHANGES = 'sys_schema_changes';
export const CHANGE_STEPS = 'sys_schema_change_steps';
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

export { autoValues, columnTypes, formats, idTypes, valueSchema, widgets };
export type { Auto, ColumnType, Format, Widget };

export type Row = Readonly<Record<string, unknown>>;

export interface ColumnModel {
  readonly name: string;
  readonly type: ColumnType;
  readonly length: number | null;
  readonly precision: number | null;
  readonly scale: number | null;
  readonly is_nullable: boolean;
  /** The value of a record that names none; null when there is no default. */
  readonly default: unknown;
  /** The id of the record, which never changes. The database makes it when it is a number. */
  readonly identity: boolean;
  /** Never returned, filtered or sorted on. */
  readonly is_hidden?: boolean;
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
  readonly is_system?: boolean;
  readonly description?: string;
  /** The values of the columns a developer added to `sys_fields`. */
  readonly extra?: Row;
}

export type IdType = (typeof idTypes)[number];

export type OnDelete = (typeof onDeleteActions)[number];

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
  readonly is_unique: boolean;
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
  /** The values of the columns a developer added to `sys_tables`. */
  readonly extra?: Row;
}

export interface TableModel extends TableDefinition {
  readonly rows: readonly Row[];
}

/** Everything stored about one table, and what its records point to. */
export interface TableRecords {
  readonly table: Row;
  readonly fields: readonly Row[];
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

const namedRecord = sysTable.pick({ id: true, name: true });
const ownRecord = sysTable.pick({ id: true, name: true, id_type: true });
const described = (value: string | null | undefined) =>
  typeof value === 'string' ? { description: value } : {};
const records = z.array(z.record(z.string(), z.unknown()));
const linkRecord = sysManyToMany.pick({
  source_relation_id: true,
  target_relation_id: true,
  name: true,
});
const indexRecord = sysIndex.pick({ id: true, is_unique: true });
const indexFieldRecord = sysIndexField.pick({
  index_id: true,
  field_id: true,
  position: true,
  descending: true,
});
const checkRecord = sysCheck.pick({ id: true, condition: true });

/** The values of a record that its schema does not know. */
function extraOf(schema: { readonly shape: object }, record: Row): { extra?: Row } {
  const extra = Object.entries(record).filter(([key]) => !Object.hasOwn(schema.shape, key));
  return extra.length === 0 ? {} : { extra: Object.fromEntries(extra) };
}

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

/** The id column, which has no record of its own: the table says its type (ADR 0030). */
export function idColumn(type: IdType): ColumnModel {
  return {
    name: 'id',
    type,
    length: null,
    precision: null,
    scale: null,
    is_nullable: false,
    default: null,
    identity: true,
  };
}

/** Turns the records of one table into its definition. */
export function buildTable(source: TableRecords): TableDefinition {
  const { id: tableId, name, id_type } = parse(ownRecord, source.table, TABLES);
  const idModel = idColumn(id_type ?? 'integer');
  const fields = byPosition(source.fields.map((row) => parse(sysField, row, `${name} field`)));
  const field = byId(fields, `${name} field`);
  const columnName = (id: number) => (id === ID_FIELD ? idModel.name : field(id).name);
  const columns = fields.map((own): ColumnModel => {
    const { length, precision, scale, default: fallback, ...others } = own.options;
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the schema checked each key; this drops the absent ones from the type
    const extras = Object.fromEntries(Object.entries(others)) as Pick<
      ColumnModel,
      'min' | 'max' | 'format' | 'choices' | 'label' | 'widget' | 'auto'
    >;
    return {
      ...extras,
      name: own.name,
      type: own.type,
      length: length ?? null,
      precision: precision ?? null,
      scale: scale ?? null,
      is_nullable: own.is_nullable,
      default: fallback ?? null,
      identity: false,
      ...(own.is_hidden ? { is_hidden: true } : {}),
      ...(own.is_system ? { is_system: true } : {}),
      ...described(own.description),
      ...extraOf(sysField, own),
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
    rows.map((row) => parse(sysRelation, row, `${name} relation`)).toSorted((a, b) => a.id - b.id);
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
    return { name: names.index(record.id), is_unique: record.is_unique, columns: own };
  });

  const constraints: ConstraintModel[] = [
    { kind: 'primary_key', name: names.primaryKey(tableId), columns: [idModel.name] },
    ...fields
      .filter((own) => own.is_unique)
      .map((own): ConstraintModel => ({
        kind: 'unique',
        name: names.uniqueField(own.id),
        columns: [own.name],
      })),
    ...wide
      .filter((index) => index.is_unique)
      .map((index): ConstraintModel => ({
        kind: 'unique',
        name: index.name,
        columns: index.columns.map((column) => column.name),
      })),
    ...outgoing.map((relation): ConstraintModel => ({
      kind: 'foreign_key',
      name: names.foreignKey(relation.id),
      columns: [columnName(relation.field_id)],
      references: { table: otherTables(relation.target_table_id).name, columns: [idModel.name] },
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
        is_unique: false,
        columns: [{ name: own.name, descending: false }],
      })),
    ...wide.filter((index) => !index.is_unique),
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
    const first = otherFields(near(link.source_relation_id).field_id);
    const second = far(link.target_relation_id);
    relations.push({
      kind: 'many_to_many',
      name: link.name,
      target: otherTables(second.target_table_id).name,
      through: otherTables(first.table_id).name,
      column: first.name,
      targetColumn: otherFields(second.field_id).name,
    });
  }

  return {
    name,
    columns: [idModel, ...columns],
    constraints,
    indexes,
    relations,
    ...extraOf(sysTable, source.table),
  };
}

/** The shape a record of this table must have: its columns and nothing else. */
function recordSchema(table: TableDefinition): z.ZodType {
  const shape = table.columns.map((column) => {
    const value = valueSchema(column);
    return [column.name, column.is_nullable ? value.nullish() : value] as const;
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
    const ownLinks = among(links, 'source_relation_id', incoming);
    const farRelations = among(relations, 'id', ownLinks, 'target_relation_id');
    const otherFields = among(fields, 'id', [...incoming, ...farRelations], 'field_id');
    const definition = buildTable({
      table,
      fields: ownFields,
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
