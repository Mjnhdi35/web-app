'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Page, Section } from '@web-app/ui/components/page';
import type { Read } from '@web-app/ui/lib/form-model';
import { sysPermission, sysRole, sysTable } from '@web-app/validation';
import { useAction } from '../hooks/use-action';
import { useRows, useTableNames } from '../hooks/use-rows';
import { api } from '../lib/client';

const actions = ['read', 'create', 'update', 'delete'];

function json(text: string): Read {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return { ok: false, message: 'must be JSON' };
  }
}

export function Role({ id }: { readonly id: number }) {
  const roles = useRows('sys_roles', sysRole, { column: 'id', op: 'eq', value: id });
  const permissions = useRows('sys_permissions', sysPermission, {
    column: 'role_id',
    op: 'eq',
    value: id,
  });
  const tables = useRows('sys_tables', sysTable);
  const { names } = useTableNames();
  const action = useAction();
  const cache = useQueryClient();

  const tableName = (row: Row) =>
    tables.data?.find((table) => table.id === row['table_id'])?.name ?? '';
  const columns = [
    { id: 'table', cell: tableName },
    textColumn('action'),
    textColumn('all_fields'),
    textColumn('filter'),
  ];
  const name = roles.data?.[0]?.name;

  return (
    <Page
      title={`Role ${name ?? String(id)}`}
      failure={action.failure ?? permissions.error?.message}
    >
      <DataTable
        columns={columns}
        rows={permissions.data}
        actions={(row) => (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              action.run(() => api.roles.revoke(id, tableName(row), String(row['action'])));
            }}
          >
            Revoke
          </Button>
        )}
      />
      <Section title="Grant">
        <ModelForm
          // The list of tables arrives after the first render.
          key={names.join()}
          title="Grant"
          submitLabel="Grant"
          fields={[
            {
              name: 'table',
              label: 'Table',
              control: 'select',
              required: true,
              options: names.map((value) => ({ value, label: value })),
            },
            {
              name: 'action',
              label: 'Action',
              control: 'select',
              required: true,
              options: actions.map((value) => ({ value, label: value })),
            },
            {
              name: 'fields',
              label: 'Fields',
              control: 'text',
              help: 'Names separated by commas; all when empty.',
              read: (text) => ({ ok: true, value: text.split(',').map((field) => field.trim()) }),
            },
            {
              name: 'filter',
              label: 'Filter',
              control: 'textarea',
              help: 'A query filter as JSON; every record when empty.',
              read: json,
            },
          ]}
          onSubmit={async ({ table, action: wanted, ...input }) => {
            await api.roles.grant(id, String(table), String(wanted), input);
            await cache.invalidateQueries();
          }}
        />
      </Section>
    </Page>
  );
}
