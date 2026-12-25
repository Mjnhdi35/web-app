/** A migrated, empty database for the tests of other packages, undone afterwards. */
import knex from 'knex';
import type { Adapter } from '@web-app/core';
import { adapterFor } from './index.ts';

export async function createSandbox(
  url: string,
): Promise<{ adapter: Adapter; discard: () => Promise<void> }> {
  const db = knex({ client: 'pg', connection: url });
  const trx = await db.transaction();
  await trx.raw('create schema sandbox');
  await trx.raw('set local search_path to sandbox');
  const adapter = adapterFor(trx);
  await adapter.migrate();
  return {
    adapter,
    discard: async () => {
      await trx.rollback();
      await db.destroy();
    },
  };
}
