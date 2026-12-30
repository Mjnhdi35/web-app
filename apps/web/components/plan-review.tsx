'use client';

import { check, z } from '@web-app/validation';
import { Button } from '@web-app/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web-app/ui/components/card';
import { useState } from 'react';
import type { usePlan } from '../hooks/use-plan';

const change = z.object({
  kind: z.string(),
  table: z.string(),
  column: z.union([z.string(), z.object({ name: z.string() })]).optional(),
});

function described(input: unknown): string {
  const known = check(change, input);
  if (!known.ok) return 'change';
  const { kind, table, column } = known.value;
  const name = typeof column === 'object' ? column.name : column;
  return `${kind.replaceAll('_', ' ')}: ${table}${name === undefined ? '' : `.${name}`}`;
}

export function PlanReview({ state }: { readonly state: ReturnType<typeof usePlan> }) {
  const { plan, failure, stale, busy } = state;
  // Kept per plan: a new plan has to be accepted again.
  const [accepted, setAccepted] = useState<unknown>();
  if (plan === undefined) return null;
  const confirmed = accepted === plan;

  return (
    <Card role="region" aria-label="Plan">
      <CardHeader>
        <CardTitle>Plan</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <ul className="grid gap-1">
          {plan.steps.map((step, index) => (
            <li key={index}>
              {described(step.change)}
              <span className="text-muted-foreground"> ({step.cost})</span>
              {step.destructive && (
                <strong className="text-destructive">
                  {' '}
                  loses data: {String(step.lost)} values
                </strong>
              )}
            </li>
          ))}
        </ul>
        {plan.destructive && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={confirmed}
              onChange={(event) => {
                setAccepted(event.target.checked ? plan : undefined);
              }}
            />
            I accept losing this data
          </label>
        )}
        {failure !== undefined && (
          <p role="alert" className="text-destructive">
            {failure}
          </p>
        )}
        <div className="flex gap-2">
          {stale ? (
            <Button onClick={() => void state.again()}>Plan again</Button>
          ) : (
            <Button
              disabled={busy || (plan.destructive && !confirmed)}
              onClick={() => void state.apply()}
            >
              Apply
            </Button>
          )}
          <Button variant="outline" onClick={state.discard}>
            Discard
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
