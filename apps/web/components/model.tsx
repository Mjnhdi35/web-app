'use client';

import { DataTable, textColumn } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Page, Section } from '@web-app/ui/components/page';
import Link from 'next/link';
import { usePlan } from '../hooks/use-plan';
import { useTables } from '../hooks/use-rows';
import { PlanReview } from './plan-review';

const columns = [
  {
    id: 'name',
    cell: (row: Readonly<Record<string, unknown>>) => (
      <Link
        className="font-medium text-primary underline underline-offset-4"
        href={`/admin/model/${encodeURIComponent(String(row['name']))}`}
      >
        {String(row['name'])}
      </Link>
    ),
  },
  textColumn('label'),
  textColumn('description'),
];

export function Model() {
  const tables = useTables();
  const plan = usePlan();
  return (
    <Page title="Data model">
      <DataTable columns={columns} rows={tables.data} />
      <PlanReview state={plan} />
      <Section title="New table">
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
      </Section>
    </Page>
  );
}
