import { TableModel } from '../../../../../components/table-model';

export default async function TableModelPage({
  params,
}: {
  readonly params: Promise<{ table: string }>;
}) {
  const name = decodeURIComponent((await params).table);
  return <TableModel key={name} name={name} />;
}
