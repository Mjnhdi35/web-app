'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { Table } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { ModelForm } from '@web-app/ui/components/model-form';
import { tableFields, tableTexts } from '../lib/table-form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  const path = `/content/${encodeURIComponent(definition.name)}`;
  const called = definition.label ?? definition.name;
  const title = id === undefined ? `New ${called}` : `${called} ${String(id)}`;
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
            await api.records.update(definition.name, { ids: [id] }, values);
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
