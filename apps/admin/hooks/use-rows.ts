'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/client';

/** Every row of a system table, up to what the API gives at once. */
export function useRows(table: string, filter?: Readonly<Record<string, unknown>>) {
  return useQuery({
    queryKey: ['records', table, filter],
    queryFn: async () =>
      (
        await api.records.query(table, {
          limit: 1000,
          ...(filter === undefined ? {} : { filter }),
        })
      ).data,
  });
}

/** The tables a developer made. */
export function useTableNames() {
  const rows = useRows('sys_tables', { column: 'is_system', op: 'eq', value: false });
  return { ...rows, names: (rows.data ?? []).map((row) => String(row['name'])) };
}
