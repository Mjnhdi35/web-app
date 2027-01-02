'use client';

import { useQuery } from '@tanstack/react-query';
import type { Relation } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable } from '@web-app/ui/components/data-table';
import { Page } from '@web-app/ui/components/page';
import { usePlan } from '../hooks/use-plan';
import { useTables } from '../hooks/use-rows';
import { api } from '../lib/client';
import { removal } from '../lib/new-relation';
import { NewRelation } from './new-relation';
import { PlanReview } from './plan-review';
import { TableTabs } from './table-tabs';

const holds: Readonly<Record<Relation['kind'], string>> = {
  many_to_one: 'one',
  one_to_many: 'many',
  many_to_many: 'many, on both sides',
};

export function TableRelations({ name }: { readonly name: string }) {
  const found = useQuery({ queryKey: ['table', name], queryFn: () => api.schema.table(name) });
  const tables = useTables();
  const plan = usePlan();
  if (found.error !== null) return <p role="alert">{found.error.message}</p>;
  if (found.data === undefined) return <p>Loading</p>;
  const { columns, relations } = found.data;

  const called = (relation: Relation) =>
    relation.kind === 'many_to_one'
      ? (columns.find((column) => column.name === relation.column)?.label ?? relation.name)
      : relation.name;

  return (
    <Page
      title={found.data.label ?? name}
      intro={found.data.description}
      failure={plan.plan === undefined ? plan.failure : undefined}
      tabs={<TableTabs table={name} current="relations" />}
    >
      <PlanReview state={plan} />
      <DataTable
        columns={[
          { id: 'name', header: 'Name', cell: (row) => String(row['name']) },
          { id: 'holds', header: 'Each record has', cell: (row) => String(row['holds']) },
          { id: 'target', header: 'Of the table', cell: (row) => String(row['target']) },
        ]}
        rows={relations.map((relation) => ({
          id: relation.name,
          name: called(relation),
          holds: holds[relation.kind],
          target:
            tables.data?.find((table) => table.name === relation.target)?.label ?? relation.target,
        }))}
        actions={(row) => {
          const relation = relations.find((one) => one.name === row['id']);
          if (relation === undefined) return null;
          return (
            <Button
              variant="ghost"
              aria-label={`Delete relation ${called(relation)}`}
              onClick={() => void plan.request([removal(name, relation)])}
            >
              Delete
            </Button>
          );
        }}
      />
      <NewRelation table={found.data} plan={plan} />
    </Page>
  );
}
