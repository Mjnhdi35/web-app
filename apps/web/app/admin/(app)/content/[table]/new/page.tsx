import { RecordForm } from '../../../../../../components/record-form';
import { developerTable } from '../../../../../../lib/definition';

export default async function NewRecordPage({
  params,
}: {
  readonly params: Promise<{ table: string }>;
}) {
  const { definition } = await developerTable(params);
  return <RecordForm definition={definition} />;
}
