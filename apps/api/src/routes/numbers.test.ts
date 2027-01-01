import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import type { SchemaChange } from '@web-app/schema-change';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('number fields', () => {
  let services: Services;
  let discard: () => Promise<void>;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    await change({
      kind: 'create_table',
      table: 'measure',
      columns: [
        { name: 'ratio', type: 'float', is_nullable: true },
        { name: 'money', type: 'decimal', precision: 30, scale: 10, is_nullable: true },
        { name: 'percent', type: 'decimal', scale: 2, precision: 5, is_nullable: true, max: 100 },
      ],
    });
  });

  afterEach(async () => {
    await discard();
  });

  async function change(...changes: SchemaChange[]) {
    const plan = await services.changes.plan(administrator, changes);
    return services.changes.apply(administrator, plan, { confirmDataLoss: true });
  }
  const create = (values: object) => services.records.create(administrator, 'measure', [values]);
  const list = (query: object = {}) => services.records.list(administrator, 'measure', query);
  const wrong = (path: string) => ({ fields: [{ path }] });

  it('keeps a real number as a number, and filters and sorts by it', async () => {
    await create({ ratio: 2.5 });
    await create({ ratio: -1.5e-7 });
    await create({ ratio: 1.7e308 });

    await expect(
      list({
        fields: ['ratio'],
        filter: { column: 'ratio', op: 'lt', value: 3 },
        sort: [{ field: 'ratio' }],
      }),
    ).resolves.toMatchObject([{ ratio: -1.5e-7 }, { ratio: 2.5 }]);
    await expect(list({ filter: { column: 'ratio', op: 'eq', value: 1.7e308 } })).resolves.toEqual([
      expect.objectContaining({ ratio: 1.7e308 }),
    ]);
  });

  it.each<[string, unknown]>([
    ['text', '2.5'],
    ['a fraction written as text', '1/3'],
    ['infinity', Number.POSITIVE_INFINITY],
    ['not a number', Number.NaN],
  ])('refuses %s for a real number', async (_case, ratio) => {
    await expect(create({ ratio })).rejects.toMatchObject(wrong('0.ratio'));
  });

  it('keeps every digit of a decimal given as text, and bounds a percentage', async () => {
    const money = '12345678901234567890.0000000001';
    await create({ money, percent: '99.99' });

    await expect(list()).resolves.toMatchObject([{ money, percent: '99.99' }]);
    await expect(create({ percent: 100.01 })).rejects.toMatchObject(wrong('0.percent'));
  });

  it.each<[string, unknown]>([
    ['a digit too many after the point', '1.005'],
    ['the same as a number', 1.005],
    ['a very small number', 1e-7],
    ['a digit too many before the point', '-1234.5'],
  ])('refuses %s instead of rounding it', async (_case, percent) => {
    await expect(create({ percent })).rejects.toMatchObject(wrong('0.percent'));
  });

  it('takes zeros that change nothing', async () => {
    await create({ percent: '012.5000' });
    await expect(list()).resolves.toMatchObject([{ percent: '12.50' }]);
  });

  it('takes bounds with a fraction, and turns into a real number from an integer', async () => {
    await change({
      kind: 'add_column',
      table: 'measure',
      column: { name: 'count', type: 'integer', is_nullable: true },
    });
    await create({ count: 3 });

    await change({ kind: 'alter_column', table: 'measure', column: 'count', type: 'float' });
    await change({ kind: 'alter_column', table: 'measure', column: 'count', min: 0.5 });

    await expect(list({ fields: ['count'] })).resolves.toEqual([{ id: 1, count: 3 }]);
    await expect(create({ count: 0.25 })).rejects.toMatchObject(wrong('0.count'));
  });
});
