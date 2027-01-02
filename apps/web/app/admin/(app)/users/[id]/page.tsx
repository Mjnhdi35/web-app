import { notFound } from 'next/navigation';
import { User } from '../../../../../components/user';

export default async function UserPage({ params }: { readonly params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  return <User key={id} id={id} />;
}
