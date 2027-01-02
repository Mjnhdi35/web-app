import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { recordIdOf } from '../../../../lib/record-id';
import { getContent, textOf, titleOf } from '../../../../lib/site-content';

type Params = Promise<{ id: string }>;

async function Record({ params }: { readonly params: Params }) {
  const id = recordIdOf((await params).id);
  const row = id === undefined ? null : await getContent(id);
  if (row === null) notFound();

  return (
    <article className="grid gap-4">
      <h1 className="text-lg font-semibold">{titleOf(row)}</h1>
      <dl className="grid gap-2">
        {Object.entries(row)
          .filter(([name]) => name !== 'id' && name !== 'title')
          .map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-muted-foreground">{name}</dt>
              <dd className="whitespace-pre-wrap">{textOf(value)}</dd>
            </div>
          ))}
      </dl>
    </article>
  );
}

export default function ItemPage({ params }: { readonly params: Params }) {
  return (
    <Suspense fallback={<p>Loading</p>}>
      <Record params={params} />
    </Suspense>
  );
}
