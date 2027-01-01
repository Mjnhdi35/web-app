'use client';

import { useQueries } from '@tanstack/react-query';
import type { Table } from '@web-app/sdk';
import { api } from '../lib/client';
import { referenceOptions, type Reference, type References } from '../lib/references';

const MAX = 1000;

async function referenceOf(name: string): Promise<Reference> {
  const target = await api.schema.table(name);
  const page = await api.records.query(name, {
    sort: [{ field: target.displayColumn ?? 'id', descending: false }],
    limit: MAX,
    total: true,
  });
  return {
    options: referenceOptions(target, page.data),
    complete: (page.total ?? page.data.length) <= page.data.length,
  };
}

/** What each relation field of the table can point at, under the name of the field. */
export function useReferences(definition: Table) {
  const relations = definition.relations.filter((relation) => relation.kind === 'many_to_one');
  return useQueries({
    queries: relations.map(({ target }) => ({
      // Under `records`, so a write to the target reads its names again.
      queryKey: ['records', target, 'reference'],
      queryFn: () => referenceOf(target),
    })),
    combine: (results) => {
      const references: References = Object.fromEntries(
        relations.flatMap(({ column }, index) => {
          const found = results[index]?.data;
          return found === undefined ? [] : [[column, found]];
        }),
      );
      return {
        references,
        pending: results.some((result) => result.isPending),
        failure: results.find((result) => result.error !== null)?.error.message,
      };
    },
  });
}
