'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { editableFields, readInput } from '@web-app/fields';
import type { Field, Table as Definition } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@web-app/ui/components/table';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, type SyntheticEvent } from 'react';
import { api } from '../lib/client';
import { textOf } from '../lib/record-inputs';
import { Select } from './select';

const PAGE = 20;
const features = tableFeatures({});
type Row = Record<string, unknown>;
const helper = createColumnHelper<typeof features, Row>();
const none: Row[] = [];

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
    () => definition.columns.filter((field) => field.hidden !== true),
    [definition],
  );
  const path = `/content/${encodeURIComponent(definition.name)}`;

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
    mutationFn: (id: number) => api.records.remove(definition.name, { ids: [id] }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['records', definition.name] }),
    onError: (error) => {
      setProblem(error.message);
    },
  });

  const columns = useMemo(
    () =>
      helper.columns(
        fields.map((field) =>
          helper.accessor((row) => textOf(field, definition, row[field.name]), {
            id: field.name,
            header: field.name,
          }),
        ),
      ),
    [definition, fields],
  );
  const table = useTable({ features, columns, data: found.data?.data ?? none });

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
  const failure = problem ?? found.error?.message;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{definition.name}</h1>
        <Button render={<Link href={`${path}/new`} />} nativeButton={false}>
          New record
        </Button>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={applyFilter}>
        <Select name="field" aria-label="Filter field">
          {fields.map((field: Field) => (
            <option key={field.name}>{field.name}</option>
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
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead
                  key={header.id}
                  aria-sort={
                    header.column.id === sort
                      ? descending
                        ? 'descending'
                        : 'ascending'
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className="font-medium"
                    onClick={() => {
                      const same = header.column.id === sort;
                      show({ page: 1, sort: header.column.id, descending: same && !descending });
                    }}
                  >
                    <table.FlexRender header={header} />
                  </button>
                </TableHead>
              ))}
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => {
            const id = Number(row.original['id']);
            return (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className="max-w-64 truncate">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
                <TableCell className="text-right">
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
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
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
