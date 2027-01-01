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
    <div className="grid gap-4">
      <h1 className="text-lg font-semibold">Content</h1>
      {tables.length === 0 ? (
        <p>There is no table yet. Make one under Data model.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map(({ name, label }) => (
            <li key={name}>
              <Link
                className="block rounded-lg border p-4"
                href={`/admin/content/${encodeURIComponent(name)}`}
              >
                {label ?? name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
