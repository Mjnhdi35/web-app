'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { sysApiToken, sysUser } from '@web-app/validation';
import { useState } from 'react';
import { useAction } from '../hooks/use-action';
import { useRows } from '../hooks/use-rows';
import { api } from '../lib/client';

const columns = ['name', 'expires_at'].map(textColumn);

export function User({ id }: { readonly id: number }) {
  const users = useRows('sys_users', sysUser.omit({ password_hash: true }), {
    column: 'id',
    op: 'eq',
    value: id,
  });
  const tokens = useRows('sys_api_tokens', sysApiToken.omit({ token_digest: true }), {
    column: 'user_id',
    op: 'eq',
    value: id,
  });
  const action = useAction();
  const cache = useQueryClient();
  // Shown once: the API keeps only its digest.
  const [issued, setIssued] = useState<string>();
  const email = users.data?.[0]?.email;

  return (
    <div className="grid gap-6">
      <h1 className="text-lg font-semibold">{email ?? `User ${String(id)}`}</h1>
      <h2 className="font-medium">Machine tokens</h2>
      {issued !== undefined && (
        <p role="status" className="rounded-lg border p-3 text-sm break-all">
          Copy the token now, it is not shown again: <code>{issued}</code>
        </p>
      )}
      <DataTable
        columns={columns}
        rows={tokens.data}
        actions={(row) => (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              action.run(() => api.users.revokeToken(Number(row['id'])));
            }}
          >
            Revoke
          </Button>
        )}
      />
      <ModelForm
        title="New token"
        submitLabel="Issue token"
        fields={[{ name: 'name', label: 'Token name', control: 'text', required: true }]}
        onSubmit={async (values) => {
          const made = await api.users.issueToken(id, { name: String(values['name']) });
          setIssued(made.token);
          await cache.invalidateQueries();
        }}
      />
      <h2 className="font-medium">New password</h2>
      <ModelForm
        title="New password"
        submitLabel="Set password"
        fields={[
          {
            name: 'password',
            label: 'Password',
            control: 'password',
            required: true,
            help: 'At least 8 characters. The sessions of this user end.',
          },
        ]}
        onSubmit={(values) => api.users.update(id, { password: String(values['password']) })}
      />
    </div>
  );
}
