import { Endpoint } from '../../../../../components/endpoint';

export default async function EndpointPage({
  params,
}: {
  readonly params: Promise<{ name: string }>;
}) {
  const name = decodeURIComponent((await params).name);
  return <Endpoint key={name} name={name} />;
}
