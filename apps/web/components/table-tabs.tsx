import Link from 'next/link';

const tabs = [
  { id: 'content', label: 'Data', path: (table: string) => `content/${table}` },
  { id: 'model', label: 'Fields', path: (table: string) => `model/${table}` },
  { id: 'relations', label: 'Relations', path: (table: string) => `model/${table}/relations` },
] as const;

/** The screens of one table. */
export function TableTabs({
  table,
  current,
}: {
  readonly table: string;
  readonly current: (typeof tabs)[number]['id'];
}) {
  return (
    <nav aria-label="Of this table" className="flex gap-4 border-b text-sm">
      {tabs.map(({ id, label, path }) => (
        <Link
          key={id}
          href={`/admin/${path(encodeURIComponent(table))}`}
          aria-current={id === current ? 'page' : undefined}
          className="-mb-px border-b-2 border-transparent px-1 py-2 text-muted-foreground hover:text-foreground aria-[current]:border-primary aria-[current]:font-medium aria-[current]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
