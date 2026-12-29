import { notFound } from 'next/navigation';
import { RecordForm } from '../../../../../components/record-form';
import { developerTable, orNotFound } from '../../../../../lib/definition';

export default async function RecordPage({
  params,
}: {
  readonly params: Promise<{ table: string; id: string }>;
}) {
  const { definition, api } = await developerTable(params);
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const record = await orNotFound(api.records.get(definition.name, id));
  return <RecordForm key={id} definition={definition} id={id} record={record} />;
}
