/** Turns a query on definitions into reads of one table at a time. */
import { check, describeProblems, z } from '@web-app/validation';
import { type Access, narrowed } from '../access/access.ts';
import { withoutSecrets } from '../access/secrets.ts';
import type { Adapter, RecordId, RecordReader } from '../database/adapter.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import { checkValues } from '../model/column-types.ts';
import { condition as leafCondition } from '../model/condition.ts';
import type { RelationModel, Row, TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import { type Condition, MAX_CONDITIONS, tooManyConditions } from '../model/filter.ts';
import { namesOf } from '../model/names.ts';

const LIMITS = { page: 100, maxPage: 1000, depth: 3, related: 1000 };

/** `total` counts the matching records of every page, and is there only when asked for. */
export interface Page {
  readonly records: Row[];
  readonly total?: number;
}

export interface Queries {
  /** `query` is checked here, so it may come straight from a request. */
  find(table: string, query: unknown, access: Access): Promise<Page>;
}

interface Include {
  readonly fields?: readonly string[] | undefined;
  readonly include?: Record<string, Include> | undefined;
}

interface Readable {
  readonly table: TableDefinition;
  readonly filter: Condition | undefined;
}

interface Node extends Readable {
  readonly wanted: readonly string[];
  readonly branches: readonly Branch[];
}

interface Branch {
  readonly name: string;
  readonly relation: RelationModel;
  /** The junction table of a many-to-many relation. */
  readonly through: Readable | undefined;
  readonly node: Node;
}

const fields = z.array(z.string()).optional();
const include: z.ZodType<Include> = z.lazy(() =>
  z.strictObject({ fields, include: z.record(z.string(), include).optional() }),
);
const querySchema = z.strictObject({
  fields,
  filter: z.unknown().optional(),
  sort: z
    .array(z.strictObject({ field: z.string(), descending: z.boolean().default(false) }))
    .max(10)
    .default([]),
  limit: z.int().min(1).max(LIMITS.maxPage).default(LIMITS.page),
  offset: z.int().min(0).default(0),
  total: z.boolean().default(false),
  include: z.record(z.string(), include).optional(),
});
const group = z.union([
  z.strictObject({ and: z.array(z.unknown()).min(1) }),
  z.strictObject({ or: z.array(z.unknown()).min(1) }),
  z.strictObject({ not: z.unknown() }),
  z.strictObject({ related: z.string(), where: z.unknown().optional() }),
]);

const textMatch = z.strictObject({
  column: z.string(),
  op: z.enum(['contains', 'starts_with', 'ends_with']),
  value: z.string().min(1),
});

const refuse = (message: string) => new ValidationError([], message);

/** Records must meet every condition there is. */
function both(first: Condition | undefined, second: Condition | undefined): Condition | undefined {
  if (first === undefined) return second;
  return second === undefined ? first : { and: [first, second] };
}

function columnOf(table: TableDefinition, name: string) {
  const column = namesOf(table).columns.get(name);
  if (column === undefined) throw refuse(`${table.name}: no field ${name}`);
  return column;
}

function relationOf(table: TableDefinition, name: string): RelationModel {
  const relation = namesOf(table).relations.get(name);
  if (relation === undefined) throw refuse(`${table.name}: no relation ${name}`);
  return relation;
}

export function createQueries(adapter: Adapter, definitions: DefinitionCache): Queries {
  /** The table as this caller may see it, and the filter its records must match. */
  const readable = async (name: string, access: Access): Promise<Readable> => {
    const definition = await definitions.get(name);
    if (definition === undefined)
      throw new SchemaError(`${name}: no table with that name`, 'not_found');
    const grant = await access(definition, 'read');
    return { table: narrowed(withoutSecrets(definition), grant), filter: grant.filter };
  };

  /** Checks a filter and replaces each relation in it by what the database has to look up. */
  const resolve = async (
    table: TableDefinition,
    input: unknown,
    budget: { left: number },
    depth: number,
    access: Access,
  ): Promise<Condition> => {
    if (budget.left-- <= 0) {
      throw refuse(tooManyConditions);
    }
    const parsed = check(group, input);
    if (!parsed.ok) {
      const text = check(textMatch, input);
      if (text.ok) {
        const { column, value } = text.value;
        const { type } = columnOf(table, column);
        if (type !== 'string' && type !== 'text') {
          throw refuse(`${column}: only a string or text field can be searched`);
        }
        checkValues({ column, op: 'eq', value }, (name) => columnOf(table, name));
        return text.value;
      }
      const leaf = check(leafCondition, input);
      if (!leaf.ok || !('column' in leaf.value)) throw refuse('the filter is not valid');
      checkValues(leaf.value, (name) => columnOf(table, name));
      return leaf.value;
    }
    const node = parsed.value;
    const inner = (part: unknown) => resolve(table, part, budget, depth, access);
    if ('and' in node) return { and: await Promise.all(node.and.map(inner)) };
    if ('or' in node) return { or: await Promise.all(node.or.map(inner)) };
    if ('not' in node) return { not: await inner(node.not) };

    if (depth >= LIMITS.depth) throw refuse('the filter goes too deep into relations');
    const relation = relationOf(table, node.related);
    const { table: target, filter } = await readable(relation.target, access);
    const asked =
      node.where === undefined
        ? undefined
        : await resolve(target, node.where, budget, depth + 1, access);
    const where = both(asked, filter);
    switch (relation.kind) {
      case 'many_to_one':
        return { exists: { table: target.name, outer: relation.column, inner: 'id', where } };
      case 'one_to_many':
        columnOf(target, relation.targetColumn);
        return { exists: { table: target.name, outer: 'id', inner: relation.targetColumn, where } };
      case 'many_to_many': {
        const through = await readable(relation.through, access);
        columnOf(through.table, relation.column);
        columnOf(through.table, relation.targetColumn);
        const far: Condition | undefined =
          where === undefined
            ? undefined
            : {
                exists: { table: target.name, outer: relation.targetColumn, inner: 'id', where },
              };
        const link = both(far, through.filter);
        return {
          exists: { table: relation.through, outer: 'id', inner: relation.column, where: link },
        };
      }
    }
  };

  /** Records of a related table, or a refusal when there are too many to return. */
  const related = async (
    reader: RecordReader,
    table: TableDefinition,
    column: string,
    values: readonly RecordId[],
    columns: readonly string[],
    filter: Condition | undefined,
  ): Promise<Row[]> => {
    if (values.length === 0) return [];
    const rows = await reader.select(table, {
      columns,
      condition: both({ column, op: 'in', value: values }, filter),
      sort: [{ column: 'id', descending: false }],
      limit: LIMITS.related + 1,
      offset: 0,
    });
    if (rows.length > LIMITS.related) {
      throw refuse(
        `more than ${String(LIMITS.related)} related records; query ${table.name} itself`,
      );
    }
    return rows;
  };

  const idsIn = (rows: readonly Row[], column: string): RecordId[] => [
    ...new Set(
      rows.flatMap((row) => {
        const id = row[column];
        return typeof id === 'string' || typeof id === 'number' ? [id] : [];
      }),
    ),
  ];

  /**
   * Checks what is asked for and gathers the definitions and grants. All of it happens
   * before the records are read, so no other read is started inside that transaction.
   */
  const prepare = async (
    { table, filter }: Readable,
    spec: Include,
    depth: number,
    access: Access,
  ): Promise<Node> => {
    const wanted = spec.fields ?? table.columns.map((c) => c.name);
    for (const name of wanted) columnOf(table, name);
    const includes = Object.entries(spec.include ?? {});
    if (includes.length > 0 && depth >= LIMITS.depth) throw refuse('relations go too deep');
    const branches: Branch[] = [];
    for (const [name, child] of includes) {
      const relation = relationOf(table, name);
      // Following a relation shows what its column holds.
      if (relation.kind === 'many_to_one') columnOf(table, relation.column);
      const target = await readable(relation.target, access);
      if (relation.kind === 'one_to_many') columnOf(target.table, relation.targetColumn);
      let through: Readable | undefined;
      if (relation.kind === 'many_to_many') {
        through = await readable(relation.through, access);
        columnOf(through.table, relation.column);
        columnOf(through.table, relation.targetColumn);
      }
      const node = await prepare(target, child, depth + 1, access);
      branches.push({ name, relation, through, node });
    }
    return { table, filter, wanted, branches };
  };

  /**
   * Reads the records `read` returns and attaches the relations asked for. The columns in
   * `keys` are returned too, so the caller can match the records to its own.
   */
  const shape = async (
    reader: RecordReader,
    { wanted, branches }: Node,
    read: (columns: string[]) => Promise<Row[]>,
    keys: readonly string[] = [],
  ): Promise<{ row: Row; shaped: Row }[]> => {
    const shown = [...new Set(['id', ...wanted, ...keys])];
    const local = branches.flatMap(({ relation }) =>
      relation.kind === 'many_to_one' ? [relation.column] : [],
    );
    const rows = await read([...new Set([...shown, ...local])]);
    const result = rows.map((row) => ({
      row,
      shaped: Object.fromEntries(shown.map((name) => [name, row[name]])),
    }));

    for (const { name, relation, through, node } of branches) {
      const load = (column: string, values: RecordId[], childKeys: readonly string[]) =>
        shape(
          reader,
          node,
          (columns) => related(reader, node.table, column, values, columns, node.filter),
          childKeys,
        );
      if (relation.kind === 'many_to_one') {
        const found = await load('id', idsIn(rows, relation.column), []);
        const byId = new Map(found.map((f) => [f.row['id'], f.shaped]));
        for (const { row, shaped } of result) {
          Object.assign(shaped, { [name]: byId.get(row[relation.column]) ?? null });
        }
      } else if (relation.kind === 'one_to_many') {
        const found = await load(relation.targetColumn, idsIn(rows, 'id'), [relation.targetColumn]);
        const byParent = Map.groupBy(found, (f) => f.row[relation.targetColumn]);
        for (const { row, shaped } of result) {
          const own = byParent.get(row['id']) ?? [];
          Object.assign(shaped, { [name]: own.map((f) => f.shaped) });
        }
      } else {
        if (through === undefined) throw new Error(`${name}: no junction table`);
        const { column, targetColumn } = relation;
        const links = await related(
          reader,
          through.table,
          column,
          idsIn(rows, 'id'),
          [column, targetColumn],
          through.filter,
        );
        const found = await load('id', idsIn(links, targetColumn), []);
        // `found` is in the order of the ids, which the related records keep.
        const byId = new Map(found.map((f, at) => [f.row['id'], { at, record: f.shaped }]));
        const linked = Map.groupBy(links, (link) => link[column]);
        for (const { row, shaped } of result) {
          const ids = new Set((linked.get(row['id']) ?? []).map((link) => link[targetColumn]));
          const own = [...ids]
            .flatMap((id) => byId.get(id) ?? [])
            .sort((a, b) => a.at - b.at)
            .map(({ record }) => record);
          Object.assign(shaped, { [name]: own });
        }
      }
    }
    return result;
  };

  return {
    async find(table, query, access) {
      const parsed = check(querySchema, query);
      if (!parsed.ok) throw refuse(describeProblems(parsed.problems));
      const { filter, sort, limit, offset, total, ...spec } = parsed.value;
      const root = await readable(table, access);
      const { table: definition, filter: granted } = root;
      const asked =
        filter === undefined
          ? undefined
          : await resolve(definition, filter, { left: MAX_CONDITIONS }, 0, access);
      const condition = both(asked, granted);
      const order = sort.map(({ field, descending }) => {
        columnOf(definition, field);
        return { column: field, descending };
      });
      // The id breaks ties, so a record is never on two pages.
      if (!order.some((o) => o.column === 'id')) order.push({ column: 'id', descending: false });

      const node = await prepare(root, spec, 0, access);
      return adapter.readRecords(async (reader) => {
        const found = await shape(reader, node, (columns) =>
          reader.select(definition, { columns, condition, sort: order, limit, offset }),
        );
        const records = found.map((f) => f.shaped);
        // In the same read as the page, so the two never disagree.
        return total ? { records, total: await reader.count(definition, condition) } : { records };
      });
    },
  };
}
