'use client';

import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@web-app/ui/components/table';
import { useMemo, type ReactNode } from 'react';

export type Row = Readonly<Record<string, unknown>>;

export interface Column {
  readonly id: string;
  /** What the head of the column says; the id when not given. */
  readonly header?: string;
  readonly cell: (row: Row) => ReactNode;
}

export interface Sort {
  readonly column: string;
  readonly descending: boolean;
  readonly onSort: (column: string, descending: boolean) => void;
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, Row>();
const none: Row[] = [];

/** A column of one value, shown as text. */
export const textColumn = (id: string): Column => ({
  id,
  cell: (row) => {
    const value = row[id];
    if (value === null || value === undefined) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
  },
});

/** Rows that the server already ordered and cut into pages. */
export function DataTable({
  columns,
  rows,
  sort,
  actions,
}: {
  readonly columns: readonly Column[];
  /** Missing while they are read. */
  readonly rows?: Row[] | undefined;
  readonly sort?: Sort;
  readonly actions?: (row: Row) => ReactNode;
}) {
  const defined = useMemo(
    () =>
      helper.columns(
        columns.map((column) =>
          helper.display({
            id: column.id,
            header: column.header ?? column.id,
            cell: ({ row }) => column.cell(row.original),
          }),
        ),
      ),
    [columns],
  );
  const table = useTable({ features, columns: defined, data: rows ?? none });

  return (
    <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
      <Table aria-busy={rows === undefined}>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const sorted = sort?.column === header.column.id;
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : undefined}
                  >
                    {sort === undefined ? (
                      <table.FlexRender header={header} />
                    ) : (
                      <button
                        type="button"
                        className="font-medium"
                        onClick={() => {
                          sort.onSort(header.column.id, sorted && !sort.descending);
                        }}
                      >
                        <table.FlexRender header={header} />
                      </button>
                    )}
                  </TableHead>
                );
              })}
              {actions !== undefined && (
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => (
                <TableCell key={cell.id} className="max-w-64 truncate">
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
              {actions !== undefined && (
                <TableCell className="text-right">{actions(row.original)}</TableCell>
              )}
            </TableRow>
          ))}
          {rows?.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={columns.length + (actions === undefined ? 0 : 1)}
                className="py-6 text-center text-muted-foreground"
              >
                Nothing here yet
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
