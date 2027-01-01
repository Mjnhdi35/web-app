'use client';

import { useQuery } from '@tanstack/react-query';
import { ApiError, type Field } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn, type Row } from '@web-app/ui/components/data-table';
import { ModelForm } from '@web-app/ui/components/model-form';
import { Page, Section } from '@web-app/ui/components/page';
import { api } from '../lib/client';
import { usePlan } from '../hooks/use-plan';
import { PlanReview } from './plan-review';
import { TableTabs } from './table-tabs';

const types: readonly Field['type'][] = [
  'string',
  'text',
  'integer',
  'bigint',
  'decimal',
  'float',
  'boolean',
  'date',
  'datetime',
  'time',
  'uuid',
  'json',
];

const columns = ['name', 'label', 'type', 'is_nullable', 'is_unique', 'description'].map(
  textColumn,
);

const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

const list = (text: string) => ({
  ok: true as const,
  value: text.split(',').map((item) => item.trim()),
});

async function addField(plan: ReturnType<typeof usePlan>, table: string, column: object) {
  try {
    await plan.save([{ kind: 'add_column', table, column }]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // The form knows its inputs without the change they are sent in.
    const fields = error.fields.map(({ path, message }) => ({
      path: path.replace('column.', ''),
      message,
    }));
    throw Object.assign(new Error(error.message), { fields });
  }
}

export function TableModel({ name }: { readonly name: string }) {
  const found = useQuery({ queryKey: ['table', name], queryFn: () => api.schema.table(name) });
  const plan = usePlan();
  if (found.error !== null) return <p role="alert">{found.error.message}</p>;
  if (found.data === undefined) return <p>Loading</p>;

  const rows: Row[] = found.data.columns.map((column) => ({ ...column }));
  const propose = (change: object) => {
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
            propose({ kind: 'delete_table' });
          }}
        >
          Delete table
        </Button>
      }
    >
      <PlanReview state={plan} />
      <DataTable
        columns={columns}
        rows={rows}
        actions={(row) =>
          row['identity'] === true || row['is_system'] === true ? null : (
            <Button
              variant="ghost"
              aria-label={`Delete field ${String(row['name'])}`}
              onClick={() => {
                propose({ kind: 'delete_column', column: row['name'] });
              }}
            >
              Delete
            </Button>
          )
        }
      />
      <Section title="New field">
        <ModelForm
          title="New field"
          submitLabel="Add field"
          fields={[
            { name: 'name', label: 'Field name', control: 'text', required: true },
            {
              name: 'type',
              label: 'Type',
              control: 'select',
              required: true,
              options: types.map((type) => ({ value: type, label: type })),
            },
            { name: 'is_nullable', label: 'May be empty', control: 'checkbox' },
            { name: 'is_unique', label: 'Unique', control: 'checkbox' },
            { name: 'label', label: 'Label', control: 'text' },
            {
              name: 'format',
              label: 'Format',
              control: 'select',
              options: options(['email', 'slug']),
              help: 'For string fields.',
            },
            {
              name: 'choices',
              label: 'Choices',
              control: 'text',
              help: 'For string fields: the only values, separated by commas.',
              read: list,
            },
            {
              name: 'widget',
              label: 'Input',
              control: 'select',
              options: options(['text', 'textarea']),
            },
            {
              name: 'auto',
              label: 'Set by the server',
              control: 'select',
              options: options(['created_at', 'updated_at', 'created_by', 'updated_by']),
              help: 'A datetime for _at, an integer for _by; may then always be empty.',
            },
          ]}
          onSubmit={(column) => {
            const is_nullable = column['auto'] !== undefined || column['is_nullable'] === true;
            return addField(plan, name, { ...column, is_nullable });
          }}
        />
      </Section>
    </Page>
  );
}
