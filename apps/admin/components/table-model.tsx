'use client';

import { useQuery } from '@tanstack/react-query';
import type { Field } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { api } from '../lib/client';
import { usePlan } from '../hooks/use-plan';
import { PlanReview } from './plan-review';

const types: readonly Field['type'][] = [
  'string',
  'text',
  'integer',
  'bigint',
  'decimal',
  'float',
  'boolean',
  'date',
  'datetime',
  'uuid',
  'json',
];

const columns = ['name', 'type', 'nullable', 'unique', 'description'].map(textColumn);

export function TableModel({ name }: { readonly name: string }) {
  const found = useQuery({ queryKey: ['table', name], queryFn: () => api.schema.table(name) });
  const plan = usePlan();
  if (found.error !== null) return <p role="alert">{found.error.message}</p>;
  if (found.data === undefined) return <p>Loading</p>;

  const rows: Row[] = found.data.columns.map((column) => ({ ...column }));
  const propose = (change: object) => {
    void plan.propose([{ table: name, ...change }]);
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Table {name}</h1>
        <Button
          variant="destructive"
          onClick={() => {
            propose({ kind: 'delete_table' });
          }}
        >
          Delete table
        </Button>
      </div>
      <PlanReview state={plan} />
      <DataTable
        columns={columns}
        rows={rows}
        actions={(row) =>
          row['identity'] === true || row['system'] === true ? null : (
            <Button
              variant="ghost"
              aria-label={`Delete field ${String(row['name'])}`}
              onClick={() => {
                propose({ kind: 'delete_column', column: row['name'] });
              }}
            >
              Delete
            </Button>
          )
        }
      />
      <h2 className="font-medium">New field</h2>
      <ModelForm
        title="New field"
        submitLabel="Plan"
        fields={[
          { name: 'name', label: 'Field name', control: 'text', required: true },
          {
            name: 'type',
            label: 'Type',
            control: 'select',
            required: true,
            options: types.map((type) => ({ value: type, label: type })),
          },
          { name: 'nullable', label: 'May be empty', control: 'checkbox' },
          { name: 'unique', label: 'Unique', control: 'checkbox' },
        ]}
        onSubmit={(column) =>
          plan.propose([
            { kind: 'add_column', table: name, column: { nullable: false, ...column } },
          ])
        }
      />
    </div>
  );
}
