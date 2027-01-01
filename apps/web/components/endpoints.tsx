'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Page, Section } from '@web-app/ui/components/page';
import { sysEndpoint, sysTable } from '@web-app/validation';
import Link from 'next/link';
import { useAction } from '../hooks/use-action';
import { useRows, useTableNames } from '../hooks/use-rows';
import { api } from '../lib/client';

export function Endpoints() {
  const endpoints = useRows('sys_endpoints', sysEndpoint);
  const tables = useRows('sys_tables', sysTable);
  const { names } = useTableNames();
  const action = useAction();
  const cache = useQueryClient();

  const columns = [
    {
      id: 'name',
      cell: (row: Row) => (
        <Link
          className="font-medium text-primary underline underline-offset-4"
          href={`/admin/endpoints/${encodeURIComponent(String(row['name']))}`}
        >
          {String(row['name'])}
        </Link>
      ),
    },
    {
      id: 'table',
      cell: (row: Row) => tables.data?.find((table) => table.id === row['table_id'])?.name ?? '',
    },
    textColumn('description'),
  ];

  return (
    <Page title="Endpoints" failure={action.failure ?? endpoints.error?.message}>
      <DataTable
        columns={columns}
        rows={endpoints.data}
        actions={(row) => (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              if (window.confirm(`Delete endpoint ${String(row['name'])}?`)) {
                action.run(() => api.endpoints.remove(String(row['name'])));
              }
            }}
          >
            Delete
          </Button>
        )}
      />
      <Section title="New endpoint">
        <ModelForm
          // The list of tables arrives after the first render.
          key={names.join()}
          title="New endpoint"
          submitLabel="Create endpoint"
          fields={[
            {
              name: 'name',
              label: 'Endpoint name',
              control: 'text',
              required: true,
              help: 'It is called at /api/<name>.',
            },
            {
              name: 'table',
              label: 'Table',
              control: 'select',
              required: true,
              options: names.map((value) => ({ value, label: value })),
            },
            { name: 'description', label: 'Description', control: 'text' },
          ]}
          onSubmit={async (values) => {
            await api.endpoints.create({
              name: String(values['name']),
              table: String(values['table']),
              ...(typeof values['description'] === 'string'
                ? { description: values['description'] }
                : {}),
            });
            await cache.invalidateQueries();
          }}
        />
      </Section>
    </Page>
  );
}
