import Link from 'next/link';
import { currentAdministrator } from '../../lib/current-user';

export default async function Home() {
  const { api } = await currentAdministrator();
  const names = (await api.schema.tables({ limit: 1000 }))
    .filter((table) => table['is_system'] !== true)
    .map((table) => String(table['name']));
  return (
    <div className="grid gap-4">
      <h1 className="text-lg font-semibold">Content</h1>
      {names.length === 0 ? (
        <p>There is no table yet. Make one with the schema API.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {names.map((name) => (
            <li key={name}>
              <Link
                className="block rounded-lg border p-4"
                href={`/content/${encodeURIComponent(name)}`}
              >
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
