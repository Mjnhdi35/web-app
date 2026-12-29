'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

/** A write made by a button: afterwards what is shown is read again. */
export function useAction() {
  const cache = useQueryClient();
  const action = useMutation({
    mutationFn: (write: () => Promise<unknown>) => write(),
    onSettled: () => cache.invalidateQueries(),
  });
  return { run: action.mutate, busy: action.isPending, failure: action.error?.message };
}
