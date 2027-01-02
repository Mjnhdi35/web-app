import { notFound } from 'next/navigation';
import { Role } from '../../../../../components/role';

export default async function RolePage({ params }: { readonly params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  return <Role key={id} id={id} />;
}
