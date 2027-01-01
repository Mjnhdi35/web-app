import { TableRelations } from '../../../../../../components/table-relations';

export default async function TableRelationsPage({
  params,
}: {
  readonly params: Promise<{ table: string }>;
}) {
  const name = decodeURIComponent((await params).table);
  return <TableRelations key={name} name={name} />;
}
