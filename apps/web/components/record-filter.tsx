'use client';

import type { Field } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import { Select } from '@web-app/ui/components/select';
import type { SyntheticEvent } from 'react';
import { readInput } from '../lib/fields';

const operators = {
  eq: 'is',
  ne: 'is not',
  contains: 'contains',
  gt: 'greater than',
  lt: 'less than',
} as const;

export interface Filter {
  readonly column: string;
  readonly op: string;
  readonly value: unknown;
}

/** One condition on one field. An empty value removes the filter. */
export function RecordFilter({
  fields,
  onFilter,
  onProblem,
}: {
  readonly fields: readonly Field[];
  readonly onFilter: (filter: Filter | undefined) => void;
  readonly onProblem: (message: string) => void;
}) {
  function apply(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const given = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = given.get(name);
      return typeof value === 'string' ? value : '';
    };
    const field = fields.find((f) => f.name === text('field'));
    const value = text('value');
    if (field === undefined || value === '') {
      onFilter(undefined);
      return;
    }
    const op = text('op');
    const read = op === 'contains' ? { ok: true as const, value } : readInput(field, value);
    if (!read.ok) {
      onProblem(`${field.name}: ${read.message}`);
      return;
    }
    onFilter({ column: field.name, op, value: read.value });
  }

  return (
    <form className="flex flex-wrap gap-2" onSubmit={apply}>
      <Select name="field" aria-label="Filter field">
        {fields.map((field) => (
          <option key={field.name} value={field.name}>
            {field.label ?? field.name}
          </option>
        ))}
      </Select>
      <Select name="op" aria-label="Filter operator">
        {Object.entries(operators).map(([op, label]) => (
          <option key={op} value={op}>
            {label}
          </option>
        ))}
      </Select>
      <Input name="value" aria-label="Filter value" className="w-48" />
      <Button type="submit" variant="outline">
        Filter
      </Button>
    </form>
  );
}
