'use client';

import { ModelForm } from '@web-app/ui/components/model-form';
import { Page } from '@web-app/ui/components/page';
import { suggestName } from '@web-app/validation';
import { useRouter } from 'next/navigation';
import { usePlan } from '../hooks/use-plan';
import { PlanReview } from './plan-review';

/** Set by the server on every write (ADR 0021). */
const times = [
  { name: 'created_at', label: 'Created', type: 'datetime' },
  { name: 'updated_at', label: 'Changed', type: 'datetime' },
  { name: 'created_by', label: 'Created by', type: 'integer' },
  { name: 'updated_by', label: 'Changed by', type: 'integer' },
].map((column) => ({ ...column, auto: column.name, is_nullable: true }));

export function NewTable() {
  const plan = usePlan();
  const router = useRouter();
  return (
    <Page title="New table" intro="Say what it holds. Its fields come next.">
      <PlanReview state={plan} />
      <ModelForm
        title="New table"
        submitLabel="Save and add fields"
        fields={[
          {
            name: 'label',
            label: 'What is it called?',
            control: 'text',
            required: true,
            help: 'In any language, as people will read it.',
          },
          {
            name: 'times',
            label: 'Remember who made and changed a record, and when',
            control: 'checkbox',
            start: 'true',
          },
          {
            name: 'table',
            label: 'Technical name',
            control: 'text',
            required: true,
            more: true,
            follows: { field: 'label', make: suggestName },
            help: 'Used by apps: small letters without accents, digits and _.',
          },
          {
            name: 'idType',
            label: 'Primary key',
            control: 'select',
            more: true,
            options: [
              { value: 'integer', label: 'Number, counted up by the database' },
              { value: 'uuid', label: 'UUID, which an app can also make itself' },
            ],
            help: 'A number when not set. It cannot be changed later.',
          },
          { name: 'description', label: 'Description', control: 'text', more: true },
        ]}
        onSubmit={async ({ times: wanted, ...table }) => {
          const columns = wanted === true ? times : [];
          if (await plan.save([{ kind: 'create_table', columns, ...table }])) {
            router.push(`/admin/model/${encodeURIComponent(String(table['table']))}`);
          }
        }}
      />
    </Page>
  );
}
