'use client';

import type { Table as Definition } from '@web-app/sdk';
import { Button } from '@web-app/ui/components/button';
import { DataTable } from '@web-app/ui/components/data-table';
import { Page } from '@web-app/ui/components/page';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useRecords } from '../hooks/use-records';
import { useHiddenColumns } from '../hooks/use-hidden-columns';
import { useNames } from '../hooks/use-references';
import { editableFields } from '../lib/fields';
import { recordIdOf } from '../lib/record-id';
import { textOf } from '../lib/table-form';
import { FieldValue } from './field-value';
import { RecordFilter, type Filter } from './record-filter';
import { TableTabs } from './table-tabs';

const PAGE = 20;

export function Records({ definition }: { readonly definition: Definition }) {
  const router = useRouter();
  const search = useSearchParams();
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
  const path = `/admin/content/${encodeURIComponent(definition.name)}`;
  const { hidden, toggle } = useHiddenColumns(definition.name);

  const show = (next: { page: number; sort: string; descending: boolean }) => {
    const query = new URLSearchParams({ page: String(next.page), sort: next.sort });
    if (next.descending) query.set('desc', '1');
    router.replace(`${path}?${query.toString()}`);
  };

  const view = { page, pageSize: PAGE, sort, descending, filter };
  const { found, remove } = useRecords(definition.name, view, setProblem);

  const rows = found.data?.data;
  const { nameOf, failure: unnamed } = useNames(definition, rows ?? []);
  const columns = useMemo(
    () =>
      fields
        .filter((field) => !hidden.includes(field.name))
        .map((field) => ({
          id: field.name,
          ...(field.label === undefined ? {} : { header: field.label }),
          cell: (row: Readonly<Record<string, unknown>>) => {
            const value = row[field.name];
            const named = value === null ? undefined : nameOf(field.name, value);
            return named ?? <FieldValue field={field} text={textOf(field, definition, value)} />;
          },
        })),
    [definition, fields, hidden, nameOf],
  );

  const failure = problem ?? found.error?.message ?? unnamed;

  return (
    <Page
      title={definition.label ?? definition.name}
      intro={definition.description}
      failure={failure}
      tabs={<TableTabs table={definition.name} current="content" />}
      actions={
        <Button render={<Link href={`${path}/new`} />} nativeButton={false}>
          New record
        </Button>
      }
    >
      <RecordFilter
        fields={fields}
        onProblem={setProblem}
        onFilter={(next) => {
          setFilter(next);
          setProblem(undefined);
          show({ page: 1, sort, descending });
        }}
      />
      <ShownColumns fields={fields} hidden={hidden} onToggle={toggle} />
      <DataTable
        columns={columns}
        rows={rows}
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
            <RowActions
              id={id}
              path={path}
              disabled={remove.isPending}
              onDelete={() => {
                remove.mutate(id);
              }}
            />
          );
        }}
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Pager
          page={page}
          total={found.isPending ? undefined : (found.data?.total ?? 0)}
          onPage={(next) => {
            show({ page: next, sort, descending });
          }}
        />
        {editableFields(definition).length === 0 && <span>This table has no fields yet.</span>}
      </div>
    </Page>
  );
}

function ShownColumns({
  fields,
  hidden,
  onToggle,
}: {
  readonly fields: Definition['columns'];
  readonly hidden: readonly string[];
  readonly onToggle: (column: string) => void;
}) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">Columns</summary>
      <div className="flex flex-wrap gap-x-4 gap-y-2 pt-2">
        {fields.map(({ name, label }) => (
          <label key={name} className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={!hidden.includes(name)}
              onChange={() => {
                onToggle(name);
              }}
            />
            {label ?? name}
          </label>
        ))}
      </div>
    </details>
  );
}

function Pager({
  page,
  total,
  onPage,
}: {
  readonly page: number;
  /** Missing while the first page loads. */
  readonly total: number | undefined;
  readonly onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil((total ?? 0) / PAGE));
  return (
    <>
      <span>
        {total === undefined
          ? 'Loading'
          : `${String(total)} records, page ${String(page)} of ${String(pages)}`}
      </span>
      <Button
        variant="outline"
        disabled={page <= 1}
        onClick={() => {
          onPage(page - 1);
        }}
      >
        Previous
      </Button>
      <Button
        variant="outline"
        disabled={page >= pages}
        onClick={() => {
          onPage(page + 1);
        }}
      >
        Next
      </Button>
    </>
  );
}

function RowActions({
  id,
  path,
  disabled,
  onDelete,
}: {
  readonly id: string | number;
  readonly path: string;
  readonly disabled: boolean;
  readonly onDelete: () => void;
}) {
  return (
    <>
      <Button variant="ghost" render={<Link href={`${path}/${String(id)}`} />} nativeButton={false}>
        Edit
      </Button>
      <Button
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          if (window.confirm(`Delete record ${String(id)}?`)) onDelete();
        }}
      >
        Delete
      </Button>
    </>
  );
}
