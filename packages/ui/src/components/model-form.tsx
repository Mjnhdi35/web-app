'use client';

import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import { Label } from '@web-app/ui/components/label';
import { Select } from '@web-app/ui/components/select';
import { Textarea } from '@web-app/ui/components/textarea';
import type { ReactNode } from 'react';
import { useModelForm, type ModelFormOptions } from '../hooks/use-model-form.ts';
import type { Control, FormField } from '../lib/form-model.ts';

const inputTypes: Partial<Record<Control, string>> = {
  email: 'email',
  password: 'password',
  date: 'date',
  datetime: 'datetime-local',
  time: 'time',
};

interface Shared {
  readonly id: string;
  readonly name: string;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-required': boolean;
  readonly onBlur: () => void;
}

function Widget({
  field,
  shared,
  value,
  change,
}: {
  readonly field: FormField;
  readonly shared: Shared;
  readonly value: string;
  readonly change: (value: string) => void;
}) {
  const onChange = (event: { target: { value: string } }) => {
    change(event.target.value);
  };
  switch (field.control) {
    case 'textarea':
      return <Textarea {...shared} value={value} onChange={onChange} />;
    case 'checkbox':
      return (
        <input
          {...shared}
          type="checkbox"
          className="size-4"
          checked={value === 'true'}
          onChange={(event) => {
            change(event.target.checked ? 'true' : '');
          }}
        />
      );
    case 'boolean':
    case 'select':
      return (
        <Select {...shared} value={value} onChange={onChange}>
          <option value="">Not set</option>
          {(field.control === 'boolean'
            ? [
                { value: 'true', label: 'true' },
                { value: 'false', label: 'false' },
              ]
            : (field.options ?? [])
          ).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      );
    case 'text':
    case 'email':
    case 'password':
    case 'number':
    case 'date':
    case 'datetime':
    case 'time':
      return (
        <Input
          {...shared}
          value={value}
          onChange={onChange}
          type={inputTypes[field.control] ?? 'text'}
          // Without it a time input refuses the seconds a stored value has.
          step={field.control === 'time' ? 1 : undefined}
          inputMode={field.control === 'number' ? 'decimal' : undefined}
          autoComplete={field.control === 'password' ? 'new-password' : 'off'}
        />
      );
  }
}

/** A form for a model: inputs, their refusals and the submit button. */
export function ModelForm({
  submitLabel = 'Save',
  title,
  actions,
  ...options
}: ModelFormOptions & {
  readonly submitLabel?: string;
  /** Names the form, for people and for tests. */
  readonly title: string;
  /** Shown beside the submit button. */
  readonly actions?: ReactNode;
}) {
  const { form, problems, failure, scope } = useModelForm(options);
  return (
    <form
      method="post"
      noValidate
      aria-label={title}
      className="grid max-w-xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      {options.fields.map((field) => {
        const id = `${scope}${field.name}`;
        const problem = problems[field.name];
        return (
          <form.Field key={field.name} name={field.name}>
            {(state) => (
              <div className="grid gap-2">
                <Label htmlFor={id}>{field.label ?? field.name}</Label>
                <Widget
                  field={field}
                  value={state.state.value}
                  change={state.handleChange}
                  shared={{
                    id,
                    name: field.name,
                    'aria-invalid': problem !== undefined,
                    'aria-describedby': problem === undefined ? undefined : `${id}-problem`,
                    'aria-required': field.required === true,
                    onBlur: state.handleBlur,
                  }}
                />
                {field.help !== undefined && (
                  <p className="text-sm text-muted-foreground">{field.help}</p>
                )}
                {problem !== undefined && (
                  <p id={`${id}-problem`} className="text-sm text-destructive">
                    {problem}
                  </p>
                )}
              </div>
            )}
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
              {submitLabel}
            </Button>
          )}
        </form.Subscribe>
        {actions}
      </div>
    </form>
  );
}
