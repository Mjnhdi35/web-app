'use client';

import { useQueryClient } from '@tanstack/react-query';
import type { EndpointMethod } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import type { Read } from '@web-app/ui/lib/form-model';
import {
  sysEndpoint,
  sysEndpointField,
  sysEndpointMethod,
  sysEndpointRole,
  sysField,
  sysRole,
} from '@web-app/validation';
import { useAction } from '../hooks/use-action';
import { useRows } from '../hooks/use-rows';
import { api } from '../lib/client';

const methods: readonly EndpointMethod[] = ['get', 'post', 'patch', 'delete'];

const split = (text: string) => text.split(',').map((part) => part.trim());

function json(text: string): Read {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return { ok: false, message: 'must be JSON' };
  }
}

const methodOf = (value: unknown) => methods.find((method) => method === value);

export function Endpoint({ name }: { readonly name: string }) {
  const endpoint = useRows('sys_endpoints', sysEndpoint, { column: 'name', op: 'eq', value: name });
  const id = endpoint.data?.[0]?.id ?? 0;
  const defined = useRows('sys_endpoint_methods', sysEndpointMethod, {
    column: 'endpoint_id',
    op: 'eq',
    value: id,
  });
  const listed = useRows('sys_endpoint_fields', sysEndpointField);
  const granted = useRows('sys_endpoint_roles', sysEndpointRole);
  const fields = useRows('sys_fields', sysField);
  const roles = useRows('sys_roles', sysRole);
  const action = useAction();
  const cache = useQueryClient();

  /** The names behind the records that link a method to fields or roles. */
  const linked = (
    links: readonly Row[] | undefined,
    key: string,
    named: readonly Row[] | undefined,
    method: Row,
  ) =>
    (links ?? [])
      .filter((link) => link['endpoint_method_id'] === method['id'])
      .map((link) => named?.find((item) => item['id'] === link[key])?.['name'])
      .filter((name) => typeof name === 'string')
      .join(', ');

  const columns = [
    textColumn('method'),
    textColumn('is_public'),
    { id: 'roles', cell: (row: Row) => linked(granted.data, 'role_id', roles.data, row) },
    { id: 'fields', cell: (row: Row) => linked(listed.data, 'field_id', fields.data, row) },
    textColumn('filter'),
  ];

  return (
    <div className="grid gap-6">
      <h1 className="text-lg font-semibold">Endpoint {name}</h1>
      <p className="text-sm text-muted-foreground">
        Called at /api/{name}. A method that is neither public nor lists a role is for
        administrators only.
      </p>
      {action.failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {action.failure}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={defined.data}
        actions={(row) => (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              const method = methodOf(row['method']);
              if (method !== undefined) action.run(() => api.endpoints.removeMethod(name, method));
            }}
          >
            Remove
          </Button>
        )}
      />
      <h2 className="font-medium">Set a method</h2>
      <ModelForm
        title="Set a method"
        submitLabel="Save method"
        fields={[
          {
            name: 'method',
            label: 'Method',
            control: 'select',
            required: true,
            options: methods.map((value) => ({ value, label: value })),
          },
          {
            name: 'is_public',
            label: 'Public',
            control: 'checkbox',
            help: 'Anyone may call it without signing in. Only get and post.',
          },
          {
            name: 'roles',
            label: 'Roles',
            control: 'text',
            help: 'Role names separated by commas.',
            read: (text) => {
              const found = split(text).map(
                (role) => roles.data?.find((item) => item.name === role)?.id,
              );
              return found.includes(undefined)
                ? { ok: false, message: 'no role with that name' }
                : { ok: true, value: found.map(Number) };
            },
          },
          {
            name: 'fields',
            label: 'Fields',
            control: 'text',
            help: 'Names separated by commas; none for delete.',
            read: (text) => ({ ok: true, value: split(text) }),
          },
          {
            name: 'filter',
            label: 'Filter',
            control: 'textarea',
            help: 'A query filter as JSON; every record when empty.',
            read: json,
          },
        ]}
        onSubmit={async ({ method, is_public: open, ...input }) => {
          const wanted = methodOf(method);
          if (wanted === undefined) return;
          await api.endpoints.setMethod(name, wanted, { ...input, is_public: open === true });
          await cache.invalidateQueries();
        }}
      />
    </div>
  );
}
