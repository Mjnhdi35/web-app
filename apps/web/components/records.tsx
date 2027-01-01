'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Field, Table as Definition } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable } from '@web-app/ui/components/data-table';
import { Input } from '@web-app/ui/components/input';
import { Select } from '@web-app/ui/components/select';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, type SyntheticEvent } from 'react';
import { useReferences } from '../hooks/use-references';
import { api } from '../lib/client';
import { editableFields, readInput } from '../lib/fields';
import { recordIdOf } from '../lib/record-id';
import { textOf } from '../lib/table-form';

const PAGE = 20;
const operators = {
  eq: 'is',
  ne: 'is not',
  contains: 'contains',
  gt: 'greater than',
  lt: 'less than',
} as const;

interface Filter {
  readonly column: string;
  readonly op: string;
  readonly value: unknown;
}

export function Records({ definition }: { readonly definition: Definition }) {
  const router = useRouter();
  const search = useSearchParams();
  const cache = useQueryClient();
  // Page and order are in the address; a filter value is not, because addresses are logged.
  const page = Math.max(1, Number(search.get('page')) || 1);
  const sort = search.get('sort') ?? 'id';
  const descending = search.get('desc') === '1';
  const [filter, setFilter] = useState<Filter>();
  const [problem, setProblem] = useState<string>();

  const fields = useMemo(
    () => definition.columns.filter((field) => field.is_hidden !== true),
    [definition],
  );
  const path = `/content/${encodeURIComponent(definition.name)}`;
  const { references, failure: unnamed } = useReferences(definition);

  const show = (next: { page: number; sort: string; descending: boolean }) => {
    const query = new URLSearchParams({ page: String(next.page), sort: next.sort });
    if (next.descending) query.set('desc', '1');
    router.replace(`${path}?${query.toString()}`);
  };

  const found = useQuery({
    queryKey: ['records', definition.name, page, sort, descending, filter],
    queryFn: () =>
      api.records.query(definition.name, {
        sort: [{ field: sort, descending }],
        limit: PAGE,
        offset: (page - 1) * PAGE,
        total: true,
        ...(filter === undefined ? {} : { filter }),
      }),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (id: string | number) => api.records.remove(definition.name, { ids: [id] }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['records', definition.name] }),
    onError: (error) => {
      setProblem(error.message);
    },
  });

  const columns = useMemo(
    () =>
      fields.map((field) => ({
        id: field.name,
        ...(field.label === undefined ? {} : { header: field.label }),
        cell: (row: Readonly<Record<string, unknown>>) => {
          const value = row[field.name];
          const named = references[field.name]?.options.find((o) => o.value === String(value));
          return named?.label ?? textOf(field, definition, value);
        },
      })),
    [definition, fields, references],
  );

  function applyFilter(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const given = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = given.get(name);
      return typeof value === 'string' ? value : '';
    };
    const field = fields.find((f) => f.name === text('field'));
    const value = text('value');
    if (field === undefined || value === '') {
      setFilter(undefined);
    } else {
      const op = text('op');
      const read = op === 'contains' ? { ok: true as const, value } : readInput(field, value);
      if (!read.ok) {
        setProblem(`${field.name}: ${read.message}`);
        return;
      }
      setFilter({ column: field.name, op, value: read.value });
    }
    setProblem(undefined);
    show({ page: 1, sort, descending });
  }

  const total = found.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const failure = problem ?? found.error?.message ?? unnamed;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{definition.label ?? definition.name}</h1>
        <Button render={<Link href={`${path}/new`} />} nativeButton={false}>
          New record
        </Button>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={applyFilter}>
        <Select name="field" aria-label="Filter field">
          {fields.map((field: Field) => (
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
      {failure !== undefined && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <DataTable
        columns={columns}
        rows={found.data?.data}
        sort={{
          column: sort,
          descending,
          onSort: (column, down) => {
            show({ page: 1, sort: column, descending: down });
          },
        }}
        actions={(row) => {
          const id = recordIdOf(String(row['id']));
          if (id === undefined) return null;
          return (
            <>
              <Button
                variant="ghost"
                render={<Link href={`${path}/${String(id)}`} />}
                nativeButton={false}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Delete record ${String(id)}?`)) remove.mutate(id);
                }}
              >
                Delete
              </Button>
            </>
          );
        }}
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>
          {found.isPending
            ? 'Loading'
            : `${String(total)} records, page ${String(page)} of ${String(pages)}`}
        </span>
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() => {
            show({ page: page - 1, sort, descending });
          }}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          disabled={page >= pages}
          onClick={() => {
            show({ page: page + 1, sort, descending });
          }}
        >
          Next
        </Button>
        {editableFields(definition).length === 0 && <span>This table has no fields yet.</span>}
      </div>
    </div>
  );
}
