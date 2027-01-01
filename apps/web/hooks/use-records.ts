import type { Page } from '@web-app/sdk';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/client';

export interface RecordsView {
  readonly page: number;
  readonly pageSize: number;
  readonly sort: string;
  readonly descending: boolean;
  readonly filter:
    { readonly column: string; readonly op: string; readonly value: unknown } | undefined;
}

/** One page of the records of a table, and the removal of one of them. */
export function useRecords(table: string, view: RecordsView, onProblem: (message: string) => void) {
  const cache = useQueryClient();
  const { page, pageSize, sort, descending, filter } = view;
  const keyOf = (number: number) => ['records', table, number, sort, descending, filter];
  const found = useQuery({
    queryKey: keyOf(page),
    queryFn: () => {
      // The page before names where this one starts; an address opened in the middle has none.
      const next = page === 1 ? null : cache.getQueryData<Page>(keyOf(page - 1))?.next;
      return api.records.query(table, {
        sort: [{ field: sort, descending }],
        limit: pageSize,
        total: true,
        ...(page > 1 && typeof next !== 'string'
          ? { offset: (page - 1) * pageSize }
          : { after: next }),
        ...(filter === undefined ? {} : { filter }),
      });
    },
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: (id: string | number) => api.records.remove(table, { ids: [id] }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['records', table] }),
    onError: (error) => {
      onProblem(error.message);
    },
  });
  return { found, remove };
}
