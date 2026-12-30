'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ApiError, type Plan } from '@web-app/sdk';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/client';

/** A schema change: proposed, shown with what it loses, and only then applied. */
export function usePlan() {
  const cache = useQueryClient();
  const router = useRouter();
  const [changes, setChanges] = useState<readonly unknown[]>([]);
  const [plan, setPlan] = useState<Plan>();
  const [failure, setFailure] = useState<string>();
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);

  const propose = async (wanted: readonly unknown[]) => {
    const made = await api.schema.plan(wanted);
    setChanges(wanted);
    setPlan(made);
    setStale(false);
    setFailure(undefined);
  };

  const discard = () => {
    setPlan(undefined);
    setStale(false);
    setFailure(undefined);
  };

  const apply = async () => {
    if (plan === undefined) return;
    setBusy(true);
    try {
      await api.schema.apply(plan, { confirmDataLoss: plan.destructive });
      discard();
      await cache.invalidateQueries();
      // The pages the server rendered read the definitions too.
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // The schema moved on, so what was shown is no longer what would happen (UI5).
      setStale(error.status === 409);
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  };

  const again = () =>
    propose(changes).catch((error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      setFailure(error.message);
    });

  return { plan, failure, stale, busy, propose, apply, discard, again };
}
