import {
  describeProblems,
  parse as parseOr,
  sysCheck,
  sysField,
  sysIndex,
  sysIndexField,
  sysManyToMany,
  sysRelation,
  sysTable,
  valueSchema,
  z,
  type SysField,
  type SysRelation,
} from '@web-app/validation';
import {
  type ColumnModel,
  type ConstraintModel,
  idColumn,
  type IndexModel,
  type RelationModel,
  type Row,
  type TableDefinition,
  type TableModel,
} from '../model/definition.ts';
import { matches, storedFilter } from '../model/filter.ts';
import {
  CHECKS,
  FIELDS,
  ID_FIELD,
  INDEX_FIELDS,
  INDEXES,
  LINKS,
  names,
  RELATIONS,
  TABLES,
} from './system-tables.ts';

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

/** The parsed records of one table, and how to find what they name by id. */
interface Source {
  readonly name: string;
  readonly tableId: number;
  readonly fields: readonly SysField[];
  readonly wide: readonly IndexModel[];
  /** Relations that start at a field of this table, and those that point at it. */
  readonly outgoing: readonly SysRelation[];
  readonly incoming: readonly SysRelation[];
  readonly columnName: (id: number) => string;
  readonly tableName: (id: number) => string;
  readonly otherField: (id: number) => { readonly name: string; readonly table_id: number };
}

function columnOf(own: SysField): ColumnModel {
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
}

const relationRecords = (rows: readonly Row[], name: string) =>
  rows.map((row) => parse(sysRelation, row, `${name} relation`)).toSorted((a, b) => a.id - b.id);

/** The indexes with records of their own; the flag of a field says the rest. */
function wideIndexes(
  source: TableRecords,
  name: string,
  columnName: (id: number) => string,
): IndexModel[] {
  const parts = byPosition(
    source.indexFields.map((row) => parse(indexFieldRecord, row, `${name} index field`)),
  );
  return source.indexes.map((row) => {
    const record = parse(indexRecord, row, `${name} index`);
    const own = parts
      .filter((part) => part.index_id === record.id)
      .map((part) => ({
        name: columnName(part.field_id ?? ID_FIELD),
        descending: part.descending,
      }));
    if (own.length === 0) throw new Error(`${names.index(record.id)}: no columns`);
    return { name: names.index(record.id), is_unique: record.is_unique, columns: own };
  });
}

function read(records: TableRecords): Source {
  const { id: tableId, name } = parse(ownRecord, records.table, TABLES);
  const fields = byPosition(records.fields.map((row) => parse(sysField, row, `${name} field`)));
  const field = byId(fields, `${name} field`);
  const columnName = (id: number) => (id === ID_FIELD ? 'id' : field(id).name);
  const otherTables = byId(
    [records.table, ...records.otherTables].map((row) => parse(namedRecord, row, `${name} other`)),
    `${name} referenced table`,
  );
  const otherField = byId(
    [...records.fields, ...records.otherFields].map((row) =>
      parse(namedRecord.extend({ table_id: z.int() }), row, `${name} other field`),
    ),
    `${name} referenced field`,
  );
  return {
    name,
    tableId,
    fields,
    wide: wideIndexes(records, name, columnName),
    outgoing: relationRecords(records.relations, name),
    incoming: relationRecords(records.incoming, name),
    columnName,
    tableName: (id) => otherTables(id).name,
    otherField,
  };
}

function constraintsOf(source: Source, checks: readonly Row[]): ConstraintModel[] {
  const { name, fields, wide, outgoing, columnName, tableName } = source;
  return [
    { kind: 'primary_key', name: names.primaryKey(source.tableId), columns: ['id'] },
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
      references: { table: tableName(relation.target_table_id), columns: ['id'] },
      onDelete: relation.on_delete,
    })),
    ...checks.map((row): ConstraintModel => {
      const record = parse(checkRecord, row, `${name} check`);
      const checkName = names.check(record.id);
      const condition = parse(storedFilter(columnName), record.condition, checkName);
      return { kind: 'check', name: checkName, condition };
    }),
  ];
}

const indexesOf = ({ fields, wide }: Source): IndexModel[] => [
  ...fields
    .filter((own) => own.is_indexed)
    .map((own) => ({
      name: names.indexedField(own.id),
      is_unique: false,
      columns: [{ name: own.name, descending: false }],
    })),
  ...wide.filter((index) => !index.is_unique),
];

function directRelations(source: Source): RelationModel[] {
  const { outgoing, incoming, columnName, tableName, otherField } = source;
  const relations: RelationModel[] = [];
  for (const relation of outgoing) {
    if (typeof relation.name !== 'string') continue;
    relations.push({
      kind: 'many_to_one',
      name: relation.name,
      target: tableName(relation.target_table_id),
      column: columnName(relation.field_id),
    });
  }
  for (const relation of incoming) {
    if (typeof relation.reverse_name !== 'string') continue;
    const from = otherField(relation.field_id);
    relations.push({
      kind: 'one_to_many',
      name: relation.reverse_name,
      target: tableName(from.table_id),
      targetColumn: from.name,
    });
  }
  return relations;
}

/** Relations through a junction table. */
function linkedRelations(source: Source, records: TableRecords): RelationModel[] {
  const { name, incoming, tableName, otherField } = source;
  const near = byId(incoming, `${name} link`);
  const far = byId(relationRecords(records.farRelations, name), `${name} link`);
  return records.links.map((row) => {
    const link = parse(linkRecord, row, `${name} link`);
    const first = otherField(near(link.source_relation_id).field_id);
    const second = far(link.target_relation_id);
    return {
      kind: 'many_to_many',
      name: link.name,
      target: tableName(second.target_table_id),
      through: tableName(first.table_id),
      column: first.name,
      targetColumn: otherField(second.field_id).name,
    };
  });
}

/** Turns the records of one table into its definition. */
export function buildTable(records: TableRecords): TableDefinition {
  const { id_type } = parse(ownRecord, records.table, TABLES);
  const source = read(records);
  return {
    name: source.name,
    columns: [idColumn(id_type ?? 'integer'), ...source.fields.map(columnOf)],
    constraints: constraintsOf(source, records.checks),
    indexes: indexesOf(source),
    relations: [...directRelations(source), ...linkedRelations(source, records)],
    ...extraOf(sysTable, records.table),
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
