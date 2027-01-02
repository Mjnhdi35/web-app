/** Reads records and attaches the relations asked for, with one read per relation. */
import type { RelationModel, Row } from '@web-app/model';
import type { RecordId, RecordReader } from '@web-app/database';
import { both, refuse, type Readable } from './readable.ts';
import type { Branch, ReadNode } from './read-tree.ts';

const MAX_RELATED = 1000;

/** A record as it was read, and as it is returned. */
interface Shaped {
  readonly row: Row;
  readonly shaped: Row;
}

type RelationOf<K extends RelationModel['kind']> = Extract<RelationModel, { kind: K }>;

/** Loads the records of the related table whose column holds one of the values. */
type Load = (
  column: string,
  values: readonly RecordId[],
  keys: readonly string[],
) => Promise<Shaped[]>;

/** Records of a related table, or a refusal when there are too many to return. */
async function related(
  reader: RecordReader,
  { table, filter }: Readable,
  column: string,
  values: readonly RecordId[],
  columns: readonly string[],
  limit?: number,
): Promise<Row[]> {
  if (values.length === 0) return [];
  const rows = await reader.select(table, {
    columns,
    condition: both({ column, op: 'in', value: values }, filter),
    sort: [{ column: 'id', descending: false }],
    limit: MAX_RELATED + 1,
    offset: 0,
    perValue: limit === undefined ? undefined : { column, limit },
  });
  if (rows.length > MAX_RELATED) {
    throw refuse(`more than ${String(MAX_RELATED)} related records; query ${table.name} itself`);
  }
  return rows;
}

const idsIn = (rows: readonly Row[], column: string): RecordId[] => [
  ...new Set(
    rows.flatMap((row) => {
      const id = row[column];
      return typeof id === 'string' || typeof id === 'number' ? [id] : [];
    }),
  ),
];

/** What one relation holds for a record. */
type Related = (row: Row) => unknown;

async function oneTarget(
  relation: RelationOf<'many_to_one'>,
  rows: readonly Row[],
  load: Load,
): Promise<Related> {
  const found = await load('id', idsIn(rows, relation.column), []);
  const byId = new Map(found.map((f) => [f.row['id'], f.shaped]));
  return (row) => byId.get(row[relation.column]) ?? null;
}

async function ownChildren(
  { targetColumn }: RelationOf<'one_to_many'>,
  rows: readonly Row[],
  load: Load,
): Promise<Related> {
  const found = await load(targetColumn, idsIn(rows, 'id'), [targetColumn]);
  const byParent = Map.groupBy(found, (f) => f.row[targetColumn]);
  return (row) => (byParent.get(row['id']) ?? []).map((f) => f.shaped);
}

async function linkedTargets(
  { column, targetColumn }: RelationOf<'many_to_many'>,
  rows: readonly Row[],
  load: Load,
  links: readonly Row[],
): Promise<Related> {
  const found = await load('id', idsIn(links, targetColumn), []);
  // `found` is in the order of the ids, which the related records keep.
  const byId = new Map(found.map((f, at) => [f.row['id'], { at, record: f.shaped }]));
  const linked = Map.groupBy(links, (link) => link[column]);
  return (row) => {
    const ids = new Set((linked.get(row['id']) ?? []).map((link) => link[targetColumn]));
    return [...ids]
      .flatMap((id) => byId.get(id) ?? [])
      .sort((a, b) => a.at - b.at)
      .map(({ record }) => record);
  };
}

async function follow(
  reader: RecordReader,
  { name, relation, limit, through, node }: Branch,
  rows: readonly Row[],
): Promise<Related> {
  // Of a many-to-many relation the links are limited, not the records they lead to.
  const most = relation.kind === 'one_to_many' ? limit : undefined;
  const load: Load = (column, values, keys) =>
    readShaped(
      reader,
      node,
      (columns) => related(reader, node, column, values, columns, most),
      keys,
    );
  switch (relation.kind) {
    case 'many_to_one':
      return oneTarget(relation, rows, load);
    case 'one_to_many':
      return ownChildren(relation, rows, load);
    case 'many_to_many': {
      if (through === undefined) throw new Error(`${name}: no junction table`);
      const { column, targetColumn } = relation;
      const ids = idsIn(rows, 'id');
      const links = await related(reader, through, column, ids, [column, targetColumn], limit);
      return linkedTargets(relation, rows, load, links);
    }
  }
}

/** The columns in `keys` are returned too, so the caller can match the records to its own. */
async function readShaped(
  reader: RecordReader,
  { wanted, branches }: ReadNode,
  read: (columns: string[]) => Promise<Row[]>,
  keys: readonly string[] = [],
): Promise<Shaped[]> {
  const shown = [...new Set(['id', ...wanted, ...keys])];
  const local = branches.flatMap(({ relation }) =>
    relation.kind === 'many_to_one' ? [relation.column] : [],
  );
  const rows = await read([...new Set([...shown, ...local])]);
  const result = rows.map((row) => ({
    row,
    shaped: Object.fromEntries(shown.map((name) => [name, row[name]])),
  }));
  for (const branch of branches) {
    const of = await follow(reader, branch, rows);
    for (const { row, shaped } of result) Object.assign(shaped, { [branch.name]: of(row) });
  }
  return result;
}

/** `read` selects the records of the first table; their relations follow. */
export async function readRecords(
  reader: RecordReader,
  node: ReadNode,
  read: (columns: string[]) => Promise<Row[]>,
): Promise<Row[]> {
  return (await readShaped(reader, node, read)).map((found) => found.shaped);
}
