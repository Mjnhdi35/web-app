'use client';

import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import { Label } from '@web-app/ui/components/label';
import { Problem } from '@web-app/ui/components/page';
import { Select } from '@web-app/ui/components/select';
import { Textarea } from '@web-app/ui/components/textarea';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { useModelForm, type ModelFormOptions } from '../hooks/use-model-form.ts';
import { listIn, listText, type Control, type FormField } from '../lib/form-model.ts';
import { Picker } from './picker.tsx';

const inputTypes: Partial<Record<Control, string>> = {
  email: 'email',
  url: 'url',
  tel: 'tel',
  password: 'password',
  date: 'date',
  datetime: 'datetime-local',
  time: 'time',
};

const truths = [
  { value: 'true', label: 'true' },
  { value: 'false', label: 'false' },
];

interface Editing {
  readonly field: FormField;
  readonly value: string;
  readonly change: (value: string) => void;
  readonly onBlur: () => void;
}

/** Remembers the names of what was found, because the field holds only the values. */
function PickerField({
  field,
  value,
  change,
  ...shared
}: Editing &
  Omit<ComponentProps<typeof Picker>, 'label' | 'many' | 'chosen' | 'search' | 'onChange'>) {
  const { many = false, options = [], search } = field;
  const [known, setKnown] = useState(options);
  const values: readonly string[] = value === '' ? [] : many ? listIn(value) : [value];
  return (
    <Picker
      {...shared}
      label={field.label ?? field.name}
      many={many}
      chosen={values.map(
        (each) => known.find((o) => o.value === each) ?? { value: each, label: each },
      )}
      search={search ?? (() => Promise.resolve(options))}
      onChange={(chosen) => {
        setKnown([...known, ...chosen]);
        const next = chosen.map((option) => option.value);
        change(many ? listText(next) : (next[0] ?? ''));
      }}
    />
  );
}

function Widget({
  field,
  value,
  change,
  ...shared
}: Editing & {
  readonly id: string;
  readonly name: string;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
  readonly 'aria-required': boolean;
}) {
  const onChange = (event: { target: { value: string } }) => {
    change(event.target.value);
  };
  const { control } = field;
  if (control === 'picker') {
    return <PickerField {...shared} field={field} value={value} change={change} />;
  }
  if (control === 'textarea') return <Textarea {...shared} value={value} onChange={onChange} />;
  if (control === 'checkbox') {
    return (
      <input
        {...shared}
        type="checkbox"
        className="size-4 accent-primary"
        checked={value === 'true'}
        onChange={(event) => {
          change(event.target.checked ? 'true' : '');
        }}
      />
    );
  }
  if (control === 'boolean' || control === 'select') {
    return (
      <Select {...shared} value={value} onChange={onChange}>
        <option value="">Not set</option>
        {(control === 'boolean' ? truths : (field.options ?? [])).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    );
  }
  return (
    <Input
      {...shared}
      value={value}
      onChange={onChange}
      type={inputTypes[control] ?? 'text'}
      // Without it a time input refuses the seconds a stored value has.
      step={control === 'time' ? 1 : undefined}
      inputMode={control === 'number' ? 'decimal' : undefined}
      autoComplete={control === 'password' ? 'new-password' : 'off'}
    />
  );
}

function FieldRow({
  id,
  problem,
  ...editing
}: Editing & { readonly id: string; readonly problem: string | undefined }) {
  const { field } = editing;
  const boxed = field.control === 'checkbox';
  return (
    <div className="grid gap-2">
      <div
        className={boxed ? 'flex flex-row-reverse items-center justify-end gap-2' : 'grid gap-2'}
      >
        <Label htmlFor={id}>{field.label ?? field.name}</Label>
        <Widget
          {...editing}
          id={id}
          name={field.name}
          aria-invalid={problem !== undefined}
          aria-describedby={problem === undefined ? undefined : `${id}-problem`}
          aria-required={field.required === true}
        />
      </div>
      {field.help !== undefined && <p className="text-sm text-muted-foreground">{field.help}</p>}
      {problem !== undefined && (
        <p id={`${id}-problem`} className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** What most people leave as it is. It opens by itself when one of its fields is refused. */
function More({ refused, children }: { readonly refused: boolean; readonly children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="rounded-lg border p-3"
      open={opened || refused}
      onToggle={(event) => {
        setOpened(event.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer text-sm font-medium">More</summary>
      <div className="grid gap-4 pt-4">{children}</div>
    </details>
  );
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
  const { form, problems, failure, scope, change } = useModelForm(options);
  const row = (field: FormField) => (
    <form.Field key={field.name} name={field.name}>
      {(state) => (
        <FieldRow
          id={`${scope}${field.name}`}
          field={field}
          problem={problems[field.name]}
          value={state.state.value}
          change={(value) => {
            change(field.name, value);
          }}
          onBlur={state.handleBlur}
        />
      )}
    </form.Field>
  );
  const more = options.fields.filter((field) => field.more === true);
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
      {options.fields.filter((field) => field.more !== true).map(row)}
      {more.length > 0 && (
        <More refused={more.some((field) => problems[field.name] !== undefined)}>
          {more.map(row)}
        </More>
      )}
      {failure !== undefined && <Problem>{failure}</Problem>}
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
