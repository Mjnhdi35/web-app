'use client';

import { DataTable, textColumn } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { sysTable } from '@web-app/validation';
import Link from 'next/link';
import { usePlan } from '../hooks/use-plan';
import { useRows } from '../hooks/use-rows';
import { PlanReview } from './plan-review';

const columns = [
  {
    id: 'name',
    cell: (row: Readonly<Record<string, unknown>>) => (
      <Link className="underline" href={`/admin/model/${encodeURIComponent(String(row['name']))}`}>
        {String(row['name'])}
      </Link>
    ),
  },
  textColumn('label'),
  textColumn('description'),
];

export function Model() {
  const tables = useRows('sys_tables', sysTable, { column: 'is_system', op: 'eq', value: false });
  const plan = usePlan();
  return (
    <div className="grid gap-6">
      <h1 className="text-lg font-semibold">Data model</h1>
      <DataTable columns={columns} rows={tables.data} />
      <PlanReview state={plan} />
      <h2 className="font-medium">New table</h2>
      <ModelForm
        title="New table"
        submitLabel="Plan"
        fields={[
          { name: 'table', label: 'Table name', control: 'text', required: true },
          {
            name: 'idType',
            label: 'Primary key',
            control: 'select',
            options: [
              { value: 'integer', label: 'Number, counted up by the database' },
              { value: 'uuid', label: 'UUID, which an app can also make itself' },
            ],
            help: 'A number when not set. It cannot be changed later.',
          },
          { name: 'description', label: 'Description', control: 'text' },
        ]}
        onSubmit={(values) => plan.propose([{ kind: 'create_table', columns: [], ...values }])}
      />
    </div>
  );
}
