'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Page, Section } from '@web-app/ui/components/page';
import { sysRole } from '@web-app/validation';
import Link from 'next/link';
import { useAction } from '../hooks/use-action';
import { useRows } from '../hooks/use-rows';
import { api } from '../lib/client';

const columns = [
  {
    id: 'name',
    cell: (row: Row) => (
      <Link
        className="font-medium text-primary underline underline-offset-4"
        href={`/admin/roles/${String(row['id'])}`}
      >
        {String(row['name'])}
      </Link>
    ),
  },
  textColumn('description'),
  textColumn('is_administrator'),
];

export function Roles() {
  const roles = useRows('sys_roles', sysRole);
  const action = useAction();
  const cache = useQueryClient();
  return (
    <Page title="Roles" failure={action.failure ?? roles.error?.message}>
      <DataTable
        columns={columns}
        rows={roles.data}
        actions={(row) => (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              if (window.confirm(`Delete role ${String(row['name'])}?`)) {
                action.run(() => api.roles.remove(Number(row['id'])));
              }
            }}
          >
            Delete
          </Button>
        )}
      />
      <Section title="New role">
        <ModelForm
          title="New role"
          submitLabel="Create role"
          fields={[
            { name: 'name', label: 'Role name', control: 'text', required: true },
            { name: 'description', label: 'Description', control: 'text' },
            {
              name: 'is_administrator',
              label: 'Administrator',
              control: 'checkbox',
              help: 'Its users may do everything, here and through the API.',
            },
          ]}
          onSubmit={async (values) => {
            await api.roles.create({
              name: String(values['name']),
              ...(typeof values['description'] === 'string'
                ? { description: values['description'] }
                : {}),
              is_administrator: values['is_administrator'] === true,
            });
            await cache.invalidateQueries();
          }}
        />
      </Section>
    </Page>
  );
}
