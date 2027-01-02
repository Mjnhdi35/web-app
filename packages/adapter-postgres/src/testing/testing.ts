/** A migrated, empty database for the tests of other packages, undone afterwards. */
import knex from 'knex';
import type { Adapter } from '@web-app/database';
import { adapterFor } from '../index.ts';

export { createScratchDatabase } from './scratch.ts';

export async function createSandbox(
  url: string,
): Promise<{ adapter: Adapter; discard: () => Promise<void> }> {
  const db = knex({ client: 'pg', connection: url });
  const trx = await db.transaction();
  const discard = async () => {
    await trx.rollback();
    await db.destroy();
  };
  const adapter = adapterFor(trx);
  try {
    await trx.raw('create schema sandbox');
    await trx.raw('set local search_path to sandbox');
    await adapter.migrate();
  } catch (error) {
    // Left open, the transaction blocks every later sandbox, and the run never ends.
    await discard();
    throw error;
  }
  return { adapter, discard };
}
