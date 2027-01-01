'use client';

import { useQuery } from '@tanstack/react-query';
import { sysTable, z } from '@web-app/validation';
import { api } from '../lib/client';

/** Every row of a system table, up to what the API gives at once. */
export function useRows<T>(
  table: string,
  record: z.ZodType<T>,
  filter?: Readonly<Record<string, unknown>>,
) {
  return useQuery({
    queryKey: ['records', table, filter],
    queryFn: async () => {
      const page = await api.records.query(table, {
        limit: 1000,
        ...(filter === undefined ? {} : { filter }),
      });
      return z.array(record).parse(page.data);
    },
  });
}

/** The tables a developer made. */
export const useTables = () =>
  useRows('sys_tables', sysTable, { column: 'is_system', op: 'eq', value: false });

export function useTableNames() {
  const rows = useTables();
  return { ...rows, names: (rows.data ?? []).map((row) => row.name) };
}
