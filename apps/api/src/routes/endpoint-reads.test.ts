// Endpoints are what the public calls most, so what one call costs is kept in view.
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { administrator, anonymous } from '@web-app/access';
import type { Adapter } from '@web-app/database';
import { expect, it } from 'vitest';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
it.skipIf(url === undefined)('reads the definitions once and the records once', async () => {
  const { adapter, discard } = await createSandbox(url ?? '');
  try {
    const read: string[] = [];
    const counting: Adapter = {
      ...adapter,
      readSchema: (work) => {
        read.push('schema');
        return adapter.readSchema(work);
      },
      readRecords: (work) => {
        read.push('records');
        return adapter.readRecords(work);
      },
    };
    const { changes, records, endpoints } = createServices(counting);
    await changes.apply(
      administrator,
      await changes.plan(administrator, [
        {
          kind: 'create_table',
          table: 'post',
          columns: [{ name: 'title', type: 'string', is_nullable: false }],
        },
      ]),
    );
    await records.create(administrator, 'post', [{ title: 'first' }]);
    await endpoints.create(administrator, { name: 'posts', table: 'post' });
    await endpoints.setMethod(administrator, 'posts', 'get', {
      is_public: true,
      fields: ['title'],
    });

    read.length = 0;
    const call = await endpoints.resolve('posts', 'get', anonymous);
    await expect(call?.list({})).resolves.toMatchObject({ records: [{ title: 'first' }] });

    expect(read).toEqual(['schema', 'records']);
  } finally {
    await discard();
  }
});
