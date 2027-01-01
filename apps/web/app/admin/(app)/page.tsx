import { Page } from '@web-app/ui/components/page';
import { sysTable, z } from '@web-app/validation';
import Link from 'next/link';
import { currentAdministrator } from '../../../lib/current-user';

export default async function Home() {
  const { api } = await currentAdministrator();
  const tables = z
    .array(sysTable)
    .parse(await api.schema.tables({ limit: 1000 }))
    .filter((table) => !table.is_system);
  return (
    <Page title="Content">
      {tables.length === 0 ? (
        <p>
          There is no table yet.{' '}
          <Link
            href="/admin/model/new"
            className="font-medium text-primary underline underline-offset-4"
          >
            Create the first one
          </Link>
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map(({ name, label }) => (
            <li key={name}>
              <Link
                className="block rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:border-primary"
                href={`/admin/content/${encodeURIComponent(name)}`}
              >
                {label ?? name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
