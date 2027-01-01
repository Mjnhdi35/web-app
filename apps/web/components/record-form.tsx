'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ApiError, type Table } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { ModelForm } from '@web-app/ui/components/model-form';
import { conflictFields, tableFields, tableTexts } from '../lib/table-form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useReferences } from '../hooks/use-references';
import { api } from '../lib/client';

export function RecordForm({
  definition,
  id,
  record,
}: {
  readonly definition: Table;
  /** Both set for a change, neither for a new record. */
  readonly id?: string | number;
  readonly record?: Readonly<Record<string, unknown>>;
}) {
  const router = useRouter();
  const cache = useQueryClient();
  const path = `/admin/content/${encodeURIComponent(definition.name)}`;
  const called = definition.label ?? definition.name;
  const title = id === undefined ? `New ${called}` : `${called} ${String(id)}`;
  // What the record held when it was last read, which a save must find unchanged.
  const [known, setKnown] = useState(record);
  const { references, pending, failure } = useReferences(definition);
  if (pending) return <p>Loading</p>;

  return (
    <div className="grid gap-4">
      <h1 className="text-lg font-semibold">{title}</h1>
      {failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <ModelForm
        title={title}
        fields={tableFields(definition, { creating: id === undefined, references })}
        initial={record === undefined ? undefined : tableTexts(definition, record)}
        onSubmit={async (values) => {
          if (id === undefined) {
            await api.records.create(definition.name, [values]);
          } else if (Object.keys(values).length > 0) {
            const expected = Object.fromEntries(
              Object.keys(values).map((name) => [name, known?.[name] ?? null]),
            );
            try {
              const target = { ids: [id], expected };
              const changed = await api.records.update(definition.name, target, values);
              if (changed.length === 0) throw new Error('This record no longer exists.');
            } catch (error) {
              if (
                !(error instanceof ApiError) ||
                error.status !== 409 ||
                error.fields.length === 0
              ) {
                throw error;
              }
              const latest = await api.records.get(definition.name, id);
              setKnown(latest);
              throw Object.assign(
                new Error('Someone else changed this record. Save again to keep your values.'),
                { fields: conflictFields(definition, latest, error.fields) },
              );
            }
          }
          await cache.invalidateQueries({ queryKey: ['records', definition.name] });
          router.push(path);
          // The next visit reads the record again.
          router.refresh();
        }}
        actions={
          <Button variant="outline" render={<Link href={path} />} nativeButton={false}>
            Cancel
          </Button>
        }
      />
    </div>
  );
}
