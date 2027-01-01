'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Select } from '@web-app/ui/components/select';
import { sysRole, sysUser } from '@web-app/validation';
import Link from 'next/link';
import { useAction } from '../hooks/use-action';
import { useRows } from '../hooks/use-rows';
import { api } from '../lib/client';

export function Users() {
  const users = useRows('sys_users', sysUser.omit({ password_hash: true }));
  const roles = useRows('sys_roles', sysRole);
  const action = useAction();
  const cache = useQueryClient();

  const columns = [
    textColumn('email'),
    textColumn('is_disabled'),
    {
      id: 'role',
      cell: (row: Row) => (
        <Select
          aria-label={`Role of ${String(row['email'])}`}
          value={typeof row['role_id'] === 'number' ? String(row['role_id']) : ''}
          disabled={action.busy}
          onChange={(event) => {
            const id = Number(row['id']);
            const role = event.target.value;
            action.run(() =>
              role === '' ? api.users.removeRole(id) : api.users.setRole(id, Number(role)),
            );
          }}
        >
          <option value="">No role</option>
          {(roles.data ?? []).map((role) => (
            <option key={role.id} value={String(role.id)}>
              {role.name}
            </option>
          ))}
        </Select>
      ),
    },
  ];

  return (
    <div className="grid gap-6">
      <h1 className="text-lg font-semibold">Users</h1>
      {action.failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {action.failure}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={users.data}
        actions={(row) => (
          <>
            <Button
              variant="ghost"
              render={<Link href={`/admin/users/${String(row['id'])}`} />}
              nativeButton={false}
            >
              Manage
            </Button>
            <Button
              variant="ghost"
              disabled={action.busy}
              onClick={() => {
                action.run(() =>
                  api.users.update(Number(row['id']), { is_disabled: row['is_disabled'] !== true }),
                );
              }}
            >
              {row['is_disabled'] === true ? 'Enable' : 'Disable'}
            </Button>
          </>
        )}
      />
      <h2 className="font-medium">New user</h2>
      <ModelForm
        title="New user"
        submitLabel="Create user"
        fields={[
          { name: 'email', label: 'Email', control: 'email', required: true },
          {
            name: 'password',
            label: 'Password',
            control: 'password',
            required: true,
            help: 'At least 8 characters.',
          },
        ]}
        onSubmit={async (values) => {
          await api.users.create({
            email: String(values['email']),
            password: String(values['password']),
          });
          await cache.invalidateQueries();
        }}
      />
    </div>
  );
}
