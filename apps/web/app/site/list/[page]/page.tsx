import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { listContent, PAGE_SIZE, positive, titleOf } from '../../../../lib/site-content';

type Params = Promise<{ page: string }>;

async function Records({ params }: { readonly params: Params }) {
  const page = positive((await params).page);
  if (page === undefined) notFound();
  const rows = await listContent(page);

  return (
    <>
      {rows.length === 0 && <p>Nothing is published here.</p>}
      <ul className="grid gap-2">
        {rows.map((row) => (
          <li key={String(row['id'])}>
            <Link className="underline" href={`/site/item/${String(row['id'])}`}>
              {titleOf(row)}
            </Link>
          </li>
        ))}
      </ul>
      <nav className="flex gap-4 text-sm">
        {page > 1 && <Link href={`/site/list/${String(page - 1)}`}>Previous</Link>}
        {rows.length === PAGE_SIZE && <Link href={`/site/list/${String(page + 1)}`}>Next</Link>}
      </nav>
    </>
  );
}

export default function ListPage({ params }: { readonly params: Params }) {
  return (
    <div className="grid gap-4">
      <h1 className="text-lg font-semibold">Content</h1>
      <Suspense fallback={<p>Loading</p>}>
        <Records params={params} />
      </Suspense>
    </div>
  );
}
