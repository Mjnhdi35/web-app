// Paging by the last record, against the whole list as the database orders it.
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator } from '@web-app/access';
import { z } from '@web-app/validation';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServices, type Services } from '../services.ts';

const url = process.env['DATABASE_URL'];
const id = z.object({ id: z.int() });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('paging by the last record', () => {
  let services: Services;
  let discard: () => Promise<void>;

  beforeAll(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    services = createServices(sandbox.adapter);
    const plan = await services.changes.plan(administrator, [
      {
        kind: 'create_table',
        table: 'track',
        columns: [
          { name: 'title', type: 'string', is_nullable: true },
          { name: 'plays', type: 'integer', is_nullable: true },
          { name: 'price', type: 'decimal', is_nullable: true, precision: 8, scale: 2 },
          { name: 'day', type: 'date', is_nullable: true },
          { name: 'at', type: 'datetime', is_nullable: true },
          { name: 'is_live', type: 'boolean', is_nullable: true },
        ],
      },
    ]);
    await services.changes.apply(administrator, plan);
    // Few different values, so that most of them repeat and some are missing.
    await services.records.create(
      administrator,
      'track',
      Array.from({ length: 24 }, (_, at) => ({
        title: [null, 'b', 'a', 'Ấ'][at % 4],
        plays: [3, null, 1][at % 3],
        price: ['1.10', '1.01', null][at % 3],
        day: [null, '2026-01-02', '2026-01-01'][at % 3],
        at: ['2026-01-01T00:00:00.123Z', null][at % 2],
        is_live: [true, false, null][at % 3],
      })),
    );
  });
  afterAll(async () => {
    await discard();
  });

  const page = (query: object) => services.records.page(administrator, 'track', query);
  const idsOf = (records: readonly unknown[]) => records.map((record) => id.parse(record).id);

  async function walk(query: object): Promise<number[][]> {
    const pages: number[][] = [];
    for (let after: string | null = null; ;) {
      const { records, next } = await page({ ...query, after });
      pages.push(idsOf(records));
      if (typeof next !== 'string') return pages;
      after = next;
    }
  }

  const fields = ['id', 'title', 'plays', 'price', 'day', 'at', 'is_live'];
  it.each(
    fields.flatMap((field): [string, boolean][] => [
      [field, false],
      [field, true],
    ]),
  )('by %s, descending %s, gives every record once and in order', async (field, descending) => {
    const sort = [
      { field, descending },
      { field: 'plays', descending: !descending },
    ];
    const whole = idsOf((await page({ sort })).records);

    const pages = await walk({ sort, limit: 5, fields: ['title'] });

    expect(pages.flat()).toEqual(whole);
    expect(pages.map((ids) => ids.length)).toEqual([5, 5, 5, 5, 4]);
  });

  it.each([false, true])(
    'tells records of one millisecond apart, descending %s',
    async (descending) => {
      const moments = ['000001', '000002', '000999', '001', '001001'].map(
        (part) => `2026-03-01T00:00:00.${part}Z`,
      );
      const made = await services.records.create(
        administrator,
        'track',
        moments.map((moment) => ({ title: 'moment', at: moment })),
      );
      const sort = [{ field: 'at', descending }];
      const filter = { column: 'title', op: 'eq', value: 'moment' };
      const expected = descending ? made.toReversed() : made;

      const pages = await walk({ sort, filter, limit: 2 });
      const { records } = await page({ sort, filter });
      await services.records.delete(administrator, 'track', { ids: made });

      expect(pages.flat()).toEqual(expected);
      const times = records.map((record) => record['at']);
      expect(descending ? times.toReversed() : times).toEqual(moments);
    },
  );

  it('has no next page when the last one is full', async () => {
    await expect(walk({ limit: 12 })).resolves.toHaveLength(2);
  });

  it('neither repeats nor skips when records come and go before the next page', async () => {
    const first = await page({ limit: 3, after: null, sort: [{ field: 'id', descending: true }] });
    await services.records.create(administrator, 'track', [{ title: 'new' }]);
    await services.records.delete(administrator, 'track', { ids: [24] });
    const second = await page({
      limit: 3,
      after: first.next,
      sort: [{ field: 'id', descending: true }],
    });
    expect(idsOf(first.records)).toEqual([24, 23, 22]);
    expect(idsOf(second.records)).toEqual([21, 20, 19]);
  });

  it('returns only the fields asked for', async () => {
    const { records } = await page({
      limit: 1,
      after: null,
      sort: [{ field: 'plays' }],
      fields: [],
    });
    expect(Object.keys(records[0] ?? {})).toEqual(['id']);
  });

  it('refuses a key of another order, one that was altered, and an offset beside it', async () => {
    const { next } = await page({ limit: 1, after: null });
    const altered = Buffer.from(
      JSON.stringify({ order: [['id', false]], values: ['1 or 1=1'] }),
    ).toString('base64url');
    const invalid = { name: 'ValidationError' };
    const mistyped = { code: 'invalid' };
    await expect(page({ after: next, sort: [{ field: 'plays' }] })).rejects.toMatchObject(invalid);
    await expect(page({ after: altered })).rejects.toMatchObject(mistyped);
    await expect(page({ after: 'nonsense' })).rejects.toMatchObject(invalid);
    await expect(page({ after: next, offset: 1 })).rejects.toMatchObject(invalid);
  });
});
