'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ApiError, type Plan } from '@web-app/sdk';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/client';

/** Nothing is lost and no table is written again, so there is nothing to ask. */
const harmless = (plan: Plan) =>
  !plan.destructive && plan.steps.every((step) => step.cost !== 'rewrite');

/**
 * Applies what loses nothing, looking once more when the schema moved on meanwhile. Answers the
 * plan, unapplied, when a person has to see it first.
 */
async function applyHarmless(
  wanted: readonly unknown[],
  repeated = false,
): Promise<Plan | undefined> {
  const made = await api.schema.plan(wanted);
  if (!harmless(made)) return made;
  try {
    await api.schema.apply(made);
    return undefined;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 409 && !repeated) return applyHarmless(wanted, true);
    // The inputs it names count the steps of the plan, not what the form sent.
    throw new Error(error.message, { cause: error });
  }
}

/** Everything that was read may have changed with the schema. */
function useReadAgain() {
  const cache = useQueryClient();
  const router = useRouter();
  return async () => {
    await cache.invalidateQueries();
    // The pages the server rendered read the definitions too.
    router.refresh();
  };
}

/** A schema change: applied at once when it is harmless, otherwise shown first. */
export function usePlan() {
  const readAgain = useReadAgain();
  const [changes, setChanges] = useState<readonly unknown[]>([]);
  const [plan, setPlan] = useState<Plan>();
  const [failure, setFailure] = useState<string>();
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);

  const show = (wanted: readonly unknown[], made: Plan | undefined) => {
    setChanges(wanted);
    setPlan(made);
    setStale(false);
    setFailure(undefined);
  };

  const applied = async () => {
    show([], undefined);
    await readAgain();
  };

  /** Answers whether it was applied; if not, the plan is on the screen. */
  const save = async (wanted: readonly unknown[]): Promise<boolean> => {
    const unapplied = await applyHarmless(wanted);
    if (unapplied === undefined) await applied();
    else show(wanted, unapplied);
    return unapplied === undefined;
  };

  /** For a button, which has no input to mark: a refusal is shown on the page. */
  const request = async (wanted: readonly unknown[]) => {
    try {
      await save(wanted);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      show([], undefined);
      setFailure(error.message);
    }
  };

  const apply = async () => {
    if (plan === undefined) return;
    setBusy(true);
    try {
      await api.schema.apply(plan, { confirmDataLoss: plan.destructive });
      await applied();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      // The schema moved on, so what was shown is no longer what would happen (UI5).
      setStale(error.status === 409);
      setFailure(error.message);
    } finally {
      setBusy(false);
    }
  };

  const again = async () => {
    try {
      show(changes, await api.schema.plan(changes));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFailure(error.message);
    }
  };

  const discard = () => {
    show([], undefined);
  };

  return { plan, failure, stale, busy, save, request, apply, discard, again };
}
