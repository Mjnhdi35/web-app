'use client';

import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn } from '@web-app/ui/components/data-table';
import { Page } from '@web-app/ui/components/page';
import Link from 'next/link';
import { useTables } from '../hooks/use-rows';

const columns = [
  {
    id: 'name',
    cell: (row: Readonly<Record<string, unknown>>) => (
      <Link
        className="font-medium text-primary underline underline-offset-4"
        href={`/admin/model/${encodeURIComponent(String(row['name']))}`}
      >
        {String(row['name'])}
      </Link>
    ),
  },
  textColumn('label'),
  textColumn('description'),
];

export function Model() {
  const tables = useTables();
  return (
    <Page
      title="Data model"
      failure={tables.error?.message}
      actions={
        <Button render={<Link href="/admin/model/new" />} nativeButton={false}>
          Create table
        </Button>
      }
    >
      <DataTable columns={columns} rows={tables.data} />
    </Page>
  );
}
