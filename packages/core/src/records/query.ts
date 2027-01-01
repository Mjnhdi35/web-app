/** Turns a query on definitions into reads of one table at a time. */
import { check, describeProblems, z } from '@web-app/validation';
import type { Access } from '../access/access.ts';
import type { Adapter } from '../database/adapter.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import type { Row, TableDefinition } from '../model/definition.ts';
import { readRecords } from './read-records.ts';
import { fields, include, readTree } from './read-tree.ts';
import { both, columnOf, lookFor, refuse } from './readable.ts';
import { resolveFilter } from './resolve-filter.ts';

const PAGE = 100;
const MAX_PAGE = 1000;

/** `total` counts the matching records of every page, and is there only when asked for. */
export interface Page {
  readonly records: Row[];
  readonly total?: number;
}

export interface Queries {
  /** `query` is checked here, so it may come straight from a request. */
  find(table: string, query: unknown, access: Access): Promise<Page>;
}

const querySchema = z.strictObject({
  fields,
  filter: z.unknown().optional(),
  sort: z
    .array(z.strictObject({ field: z.string(), descending: z.boolean().default(false) }))
    .max(10)
    .default([]),
  limit: z.int().min(1).max(MAX_PAGE).default(PAGE),
  offset: z.int().min(0).default(0),
  total: z.boolean().default(false),
  include: z.record(z.string(), include).optional(),
});

function orderOf(
  table: TableDefinition,
  sort: readonly { readonly field: string; readonly descending: boolean }[],
) {
  const order = sort.map(({ field, descending }) => {
    columnOf(table, field);
    return { column: field, descending };
  });
  // The id breaks ties, so a record is never on two pages.
  if (!order.some((o) => o.column === 'id')) order.push({ column: 'id', descending: false });
  return order;
}

export function createQueries(adapter: Adapter, definitions: DefinitionCache): Queries {
  return {
    async find(table, query, access) {
      const parsed = check(querySchema, query);
      if (!parsed.ok) throw refuse(describeProblems(parsed.problems));
      const { filter, sort, limit, offset, total, ...spec } = parsed.value;
      const look = lookFor(definitions, access);
      const root = await look(table);
      const { table: definition } = root;
      const asked =
        filter === undefined ? undefined : await resolveFilter(definition, filter, look);
      const condition = both(asked, root.filter);
      const order = orderOf(definition, sort);
      const node = await readTree(root, spec, look);
      return adapter.readRecords(async (reader) => {
        const records = await readRecords(reader, node, (columns) =>
          reader.select(definition, { columns, condition, sort: order, limit, offset }),
        );
        // In the same read as the page, so the two never disagree.
        return total ? { records, total: await reader.count(definition, condition) } : { records };
      });
    },
  };
}
