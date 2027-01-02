import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import type { SchemaChange } from '@web-app/schema-change';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

const column = (name: string, type: 'integer' | 'decimal' | 'string', extra: object = {}) => ({
  name,
  type,
  is_nullable: true,
  ...extra,
});

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('min and max of a field', () => {
  let services: Services;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    await change({
      kind: 'create_table',
      table: 'item',
      columns: [column('count', 'integer', { min: 1, max: 10 }), column('price', 'decimal')],
    });
  });

  afterEach(async () => {
    await discard();
  });

  async function change(...changes: SchemaChange[]) {
    const plan = await services.changes.plan(administrator, changes);
    return services.changes.apply(administrator, plan, { confirmDataLoss: true });
  }
  const create = (values: object) => services.records.create(administrator, 'item', [values]);
  const alter = { kind: 'alter_column', table: 'item' } as const;
  const invalid = (path: string, message: string) => ({ fields: [{ path, message }] });

  it('refuses a value outside them, on create and on update', async () => {
    await expect(create({ count: 1 })).resolves.toEqual([1]);
    await expect(create({ count: 10 })).resolves.toEqual([2]);
    await expect(create({ count: null })).resolves.toEqual([3]);
    await expect(create({ count: 0 })).rejects.toMatchObject(
      invalid('0.count', 'must be at least 1'),
    );
    await expect(
      services.records.update(administrator, 'item', { ids: [1] }, { count: 11 }),
    ).rejects.toMatchObject(invalid('count', 'must be at most 10'));
  });

  it('are stored, described, and removed with null', async () => {
    const described = () => services.definitions.getTable(administrator, 'item');
    await expect(described()).resolves.toMatchObject({
      columns: [{ name: 'id' }, { name: 'count', min: 1, max: 10 }, { name: 'price' }],
    });

    await change({ ...alter, column: 'count', max: null });

    await expect(create({ count: 1000 })).resolves.toEqual([1]);
    await expect(create({ count: 0 })).rejects.toMatchObject(
      invalid('0.count', 'must be at least 1'),
    );
  });

  it('are refused when records already break them', async () => {
    await create({ price: '5.50' });
    await expect(change({ ...alter, column: 'price', max: 5 })).rejects.toThrow(
      'item.price: 1 record(s) are above 5',
    );
    await expect(change({ ...alter, column: 'price', min: 6 })).rejects.toThrow('below 6');
    await change({ ...alter, column: 'price', min: 0, max: 6 });
    await expect(create({ price: '6.01' })).rejects.toMatchObject(
      invalid('0.price', 'must be at most 6'),
    );
  });

  it.each<[string, SchemaChange, string]>([
    [
      'a text field',
      { kind: 'add_column', table: 'item', column: column('note', 'string', { min: 1 }) },
      'min and max are for numbers',
    ],
    ['min above max', { ...alter, column: 'count', min: 20 }, 'min is above max'],
    [
      'a default outside them',
      { ...alter, column: 'count', default: 50 },
      'the default is outside min and max',
    ],
    [
      'a fraction for an integer',
      { ...alter, column: 'count', max: 9.5 },
      'min and max of a whole number must be whole',
    ],
  ])('refuses %s', async (_case, wanted, message) => {
    await expect(change(wanted)).rejects.toThrow(message);
  });
});
