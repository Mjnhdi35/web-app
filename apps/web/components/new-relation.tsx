'use client';

import { useQuery } from '@tanstack/react-query';
import { ApiError, type Table } from '@web-app/sdk';
import { Label } from '@web-app/ui/components/label';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Problem, Section } from '@web-app/ui/components/page';
import { Select } from '@web-app/ui/components/select';
import { useId, useState } from 'react';
import type { usePlan } from '../hooks/use-plan';
import { useTables } from '../hooks/use-rows';
import { api } from '../lib/client';
import {
  relationChange,
  relationFields,
  relationInput,
  sentence,
  shapes,
  type Shape,
} from '../lib/new-relation';

export function NewRelation({
  table,
  plan,
}: {
  readonly table: Table;
  readonly plan: ReturnType<typeof usePlan>;
}) {
  const scope = useId();
  const tables = useTables();
  const [target, setTarget] = useState('');
  const [shape, setShape] = useState<Shape>('one');
  const [made, setMade] = useState(0);
  const other = useQuery({
    queryKey: ['table', target],
    queryFn: () => api.schema.table(target),
    enabled: target !== '',
  });
  const failure = tables.error ?? other.error;

  return (
    <Section title="New relation">
      {failure !== null && <Problem>{failure.message}</Problem>}
      <div className="grid max-w-xl gap-2">
        <Label htmlFor={scope}>The other table</Label>
        <Select
          id={scope}
          value={target}
          onChange={(event) => {
            setTarget(event.target.value);
          }}
        >
          <option value="">Choose a table</option>
          {(tables.data ?? []).map(({ name, label }) => (
            <option key={name} value={name}>
              {label ?? name}
            </option>
          ))}
        </Select>
      </div>
      {other.data !== undefined && (
        <>
          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-2 font-medium">Which is true?</legend>
            {shapes.map((each) => (
              <label key={each} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${scope}shape`}
                  className="size-4 accent-primary"
                  checked={each === shape}
                  onChange={() => {
                    setShape(each);
                  }}
                />
                {sentence(each, table, other.data)}
              </label>
            ))}
          </fieldset>
          {shape === 'both' && (
            <p className="text-sm text-muted-foreground">
              Deleting a record takes away its links, never the records at the other end.
            </p>
          )}
          <ModelForm
            key={`${target} ${shape} ${String(made)}`}
            title="New relation"
            submitLabel="Add relation"
            fields={relationFields(shape, table, other.data)}
            onSubmit={async (values) => {
              try {
                await plan.save([relationChange(shape, table, other.data, values)]);
                setMade(made + 1);
              } catch (error) {
                if (!(error instanceof ApiError)) throw error;
                const fields = error.fields.map(({ path, message }) => ({
                  path: relationInput(shape, path),
                  message,
                }));
                throw Object.assign(new Error(error.message), { fields });
              }
            }}
          />
        </>
      )}
    </Section>
  );
}
