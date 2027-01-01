import Link from 'next/link';

const tabs = [
  { id: 'content', label: 'Data' },
  { id: 'model', label: 'Fields' },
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
      {tabs.map(({ id, label }) => (
        <Link
          key={id}
          href={`/admin/${id}/${encodeURIComponent(table)}`}
          aria-current={id === current ? 'page' : undefined}
          className="-mb-px border-b-2 border-transparent px-1 py-2 text-muted-foreground hover:text-foreground aria-[current]:border-primary aria-[current]:font-medium aria-[current]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
