import { ApiError, type Table } from '@web-app/sdk';
import { notFound } from 'next/navigation';
import { currentAdministrator } from './current-user';

export async function orNotFound<T>(read: Promise<T>): Promise<T> {
  return read.catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  });
}

/** The table named in the address. System tables are not edited here. */
export async function developerTable(
  param: Promise<{ table: string }>,
): Promise<{ definition: Table; api: Awaited<ReturnType<typeof currentAdministrator>>['api'] }> {
  const { api } = await currentAdministrator();
  const name = decodeURIComponent((await param).table);
  if (name.startsWith('sys_')) notFound();
  return { definition: await orNotFound(api.schema.table(name)), api };
}
