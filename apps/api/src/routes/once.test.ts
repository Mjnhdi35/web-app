import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL: the key and the records are kept by one transaction.
describe.skipIf(url === undefined)('a create with a key', () => {
  let services: Services;
  let discard: () => Promise<void>;
  const key = 'save-0001';

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    const plan = await services.changes.plan(administrator, [
      {
        kind: 'create_table',
        table: 'order',
        columns: [{ name: 'code', type: 'string', is_nullable: false, is_unique: true }],
      },
      {
        kind: 'create_table',
        table: 'note',
        columns: [{ name: 'code', type: 'string', is_nullable: false }],
      },
    ]);
    await services.changes.apply(administrator, plan);
  });

  afterEach(async () => {
    await discard();
  });

  const create = (code: string, given: unknown = key, table = 'order') =>
    services.records.create(administrator, table, [{ code }], given);
  const codes = async () =>
    (await services.records.list(administrator, 'order')).map((row) => row['code']);

  it('answers the first ids when it is sent again', async () => {
    const first = await create('a');
    await expect(create('a')).resolves.toEqual(first);
    await expect(codes()).resolves.toEqual(['a']);
  });

  it('happens once when both arrive together', async () => {
    const [one, two] = await Promise.all([create('a'), create('a')]);
    expect(one).toEqual(two);
    await expect(codes()).resolves.toEqual(['a']);
  });

  it('is refused for other records, and free for another table', async () => {
    await create('a');
    await expect(create('b')).rejects.toMatchObject({ code: 'conflict' });
    await expect(create('a', key, 'note')).resolves.toHaveLength(1);
    await expect(codes()).resolves.toEqual(['a']);
  });

  it('can be used again after a create that was refused', async () => {
    await create('taken', 'save-0000');
    await expect(create('taken')).rejects.toThrow('code');
    await expect(create('free')).resolves.toHaveLength(1);
  });

  it.each([['short'], ['x'.repeat(201)], [7]])('refuses the key %j', async (given) => {
    await expect(create('a', given)).rejects.toThrow('idempotency key');
    await expect(codes()).resolves.toEqual([]);
  });

  it('is not told to a caller who may not create', async () => {
    await create('a');
    await expect(
      services.records.create({ userId: 7 }, 'order', [{ code: 'a' }], key),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});
