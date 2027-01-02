/** Turns a query on definitions into reads of one table at a time. */
import { check, describeProblems, z } from '@web-app/validation';
import type { Row, TableDefinition } from '@web-app/model';
import type { Adapter } from '@web-app/database';
import type { DefinitionCache } from '@web-app/metadata';
import type { Access } from '@web-app/access';
import { readRecords } from './read-records.ts';
import { keyAfter, pastKey } from './page-key.ts';
import { fields, include, readTree } from './read-tree.ts';
import { both, columnOf, lookFor, refuse } from './readable.ts';
import { resolveFilter } from './resolve-filter.ts';

const PAGE = 100;
const MAX_PAGE = 1000;

/** `total` counts the matching records of every page, and is there only when asked for. */
export interface Page {
  readonly records: Row[];
  readonly total?: number;
  /** Given as `after`, asks for the next page; only when `after` was given, and null at the end. */
  readonly next?: string | null;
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
  // Null asks for the first page.
  after: z.string().max(10_000).nullable().optional(),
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
  const id = order.findIndex((o) => o.column === 'id');
  // No two records share an id, so nothing after it can change the order.
  return id === -1 ? [...order, { column: 'id', descending: false }] : order.slice(0, id + 1);
}

export function createQueries(adapter: Adapter, definitions: DefinitionCache): Queries {
  return {
    async find(table, query, access) {
      const parsed = check(querySchema, query);
      if (!parsed.ok) throw refuse(describeProblems(parsed.problems));
      const { filter, sort, limit, offset, after, total, ...spec } = parsed.value;
      if (after !== undefined && offset > 0) throw refuse('give either after or offset');
      const look = lookFor(definitions, access);
      const root = await look(table);
      const { table: definition } = root;
      const asked =
        filter === undefined ? undefined : await resolveFilter(definition, filter, look);
      const condition = both(asked, root.filter);
      const order = orderOf(definition, sort);
      const node = await readTree(root, spec, look);
      const past = typeof after === 'string' ? pastKey(definition, order, after) : undefined;
      return adapter.readRecords(async (reader) => {
        let next: string | null = null;
        const records = await readRecords(reader, node, async (columns) => {
          const selection = { condition: both(condition, past), sort: order, offset };
          if (after === undefined)
            return reader.select(definition, { ...selection, columns, limit });
          const keyed = [...new Set([...columns, ...order.map((o) => o.column)])];
          // One more than asked for tells whether there is a next page.
          const rows = await reader.select(definition, {
            ...selection,
            columns: keyed,
            limit: limit + 1,
          });
          const last = rows[limit - 1];
          if (rows.length > limit && last !== undefined) next = keyAfter(last, order);
          return rows.slice(0, limit);
        });
        return {
          records,
          ...(after === undefined ? {} : { next }),
          // In the same read as the page, so the two never disagree.
          ...(total ? { total: await reader.count(definition, condition) } : {}),
        };
      });
    },
  };
}
