import { Records } from '../../../../../components/records';
import { developerTable } from '../../../../../lib/definition';

export default async function RecordsPage({
  params,
}: {
  readonly params: Promise<{ table: string }>;
}) {
  const { definition } = await developerTable(params);
  return <Records key={definition.name} definition={definition} />;
}
