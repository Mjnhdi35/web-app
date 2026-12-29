'use client';

import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { editableFields, inputKind, type InputKind } from '@web-app/fields';
import { ApiError, type Table } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import { Label } from '@web-app/ui/components/label';
import { Textarea } from '@web-app/ui/components/textarea';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { api } from '../lib/client';
import { initialInputs, valuesToSend, type Inputs } from '../lib/record-inputs';
import { Select } from './select';

const inputTypes: Partial<Record<InputKind, string>> = {
  date: 'date',
  datetime: 'datetime-local',
};

type Problems = Readonly<Record<string, string>>;

const byField = (problems: readonly { path: string; message: string }[]): Problems =>
  Object.fromEntries(
    // The API numbers the records of a write: `0.title`.
    problems.map(({ path, message }) => [path.replace(/^\d+\./, ''), message]),
  );

export function RecordForm({
  definition,
  id,
  record,
}: {
  readonly definition: Table;
  /** Both set for a change, neither for a new record. */
  readonly id?: number;
  readonly record?: Readonly<Record<string, unknown>>;
}) {
  const router = useRouter();
  const cache = useQueryClient();
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string>();
  const before = record === undefined ? undefined : initialInputs(definition, record);
  const path = `/content/${encodeURIComponent(definition.name)}`;
  // Next keeps a page that was left, hidden, so ids must not repeat between two forms.
  const scope = useId();

  const form = useForm({
    defaultValues: before ?? initialInputs(definition),
    onSubmit: async ({ value }: { value: Inputs }) => {
      setFailure(undefined);
      const read = valuesToSend(definition, value, before);
      setProblems(read.ok ? {} : byField(read.problems));
      if (!read.ok) return;
      try {
        if (id === undefined) {
          await api.records.create(definition.name, [read.values]);
        } else if (Object.keys(read.values).length > 0) {
          await api.records.update(definition.name, { ids: [id] }, read.values);
        }
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.status === 401) window.location.assign('/sign-in');
        setProblems(byField(error.fields));
        setFailure(error.message);
        return;
      }
      await cache.invalidateQueries({ queryKey: ['records', definition.name] });
      router.push(path);
      // The next visit reads the record again.
      router.refresh();
    },
  });

  // For the same reason the form is emptied when its page is left: hiding runs this cleanup.
  useEffect(
    () => () => {
      form.reset();
      setProblems({});
      setFailure(undefined);
    },
    [form],
  );

  return (
    <form
      method="post"
      noValidate
      className="grid max-w-xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h1 className="text-lg font-semibold">
        {id === undefined ? `New ${definition.name}` : `${definition.name} ${String(id)}`}
      </h1>
      {editableFields(definition).map((column) => {
        const kind = inputKind(column, definition);
        const problem = problems[column.name];
        const inputId = `${scope}${column.name}`;
        const required = !column.nullable && column.default === null && id === undefined;
        return (
          <form.Field key={column.name} name={column.name}>
            {(field) => {
              const shared = {
                id: inputId,
                name: column.name,
                value: field.state.value,
                'aria-invalid': problem !== undefined,
                'aria-describedby': problem === undefined ? undefined : `${inputId}-problem`,
                'aria-required': required,
                onBlur: field.handleBlur,
                onChange: (event: { target: { value: string } }) => {
                  field.handleChange(event.target.value);
                },
              };
              return (
                <div className="grid gap-2">
                  <Label htmlFor={inputId}>{column.name}</Label>
                  {kind === 'textarea' || kind === 'json' ? (
                    <Textarea {...shared} />
                  ) : kind === 'switch' ? (
                    <Select {...shared}>
                      <option value="">Not set</option>
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </Select>
                  ) : (
                    <Input
                      {...shared}
                      type={inputTypes[kind] ?? 'text'}
                      inputMode={kind === 'number' || kind === 'reference' ? 'decimal' : undefined}
                    />
                  )}
                  {column.description !== undefined && (
                    <p className="text-sm text-muted-foreground">{column.description}</p>
                  )}
                  {problem !== undefined && (
                    <p id={`${inputId}-problem`} className="text-sm text-destructive">
                      {problem}
                    </p>
                  )}
                </div>
              );
            }}
          </form.Field>
        );
      })}
      {failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div className="flex gap-2">
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(busy) => (
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          )}
        </form.Subscribe>
        <Button variant="outline" render={<Link href={path} />} nativeButton={false}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
