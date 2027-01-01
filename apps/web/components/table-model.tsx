'use client';

import { useQuery } from '@tanstack/react-query';
import type { Field } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Column } from '@web-app/ui/components/data-table';
import { Page } from '@web-app/ui/components/page';
import { usePlan } from '../hooks/use-plan';
import { api } from '../lib/client';
import { kindNames } from '../lib/new-field';
import { NewFields } from './new-fields';
import { PlanReview } from './plan-review';
import { TableTabs } from './table-tabs';

const mark = (id: string, header: string, holds: (value: unknown) => boolean): Column => ({
  id,
  header,
  cell: (row) => (holds(row[id]) ? 'Yes' : ''),
});

const columns: readonly Column[] = [
  { id: 'label', header: 'Name', cell: (row) => String(row['label'] ?? row['name']) },
  { id: 'kind', header: 'Kind', cell: (row) => String(row['kind']) },
  mark('is_nullable', 'Required', (value) => value === false),
  mark('is_unique', 'Unique', (value) => value === true),
  { ...textColumn('name'), header: 'Technical name' },
  { ...textColumn('description'), header: 'Description' },
];

const kindOf = ({ meaning, type }: Field) => (meaning === undefined ? type : kindNames[meaning]);

export function TableModel({ name }: { readonly name: string }) {
  const found = useQuery({ queryKey: ['table', name], queryFn: () => api.schema.table(name) });
  const plan = usePlan();
  if (found.error !== null) return <p role="alert">{found.error.message}</p>;
  if (found.data === undefined) return <p>Loading</p>;

  const request = (change: object) => {
    void plan.request([{ table: name, ...change }]);
  };

  return (
    <Page
      title={found.data.label ?? name}
      intro={found.data.description}
      // With a plan on the screen its own box says it.
      failure={plan.plan === undefined ? plan.failure : undefined}
      tabs={<TableTabs table={name} current="model" />}
      actions={
        <Button
          variant="destructive"
          onClick={() => {
            request({ kind: 'delete_table' });
          }}
        >
          Delete table
        </Button>
      }
    >
      <PlanReview state={plan} />
      <DataTable
        columns={columns}
        rows={found.data.columns.map((column) => ({ ...column, kind: kindOf(column) }))}
        actions={(row) =>
          row['identity'] === true || row['is_system'] === true ? null : (
            <Button
              variant="ghost"
              aria-label={`Delete field ${String(row['name'])}`}
              onClick={() => {
                request({ kind: 'delete_column', column: row['name'], withRules: true });
              }}
            >
              Delete
            </Button>
          )
        }
      />
      <NewFields table={found.data} plan={plan} />
    </Page>
  );
}
