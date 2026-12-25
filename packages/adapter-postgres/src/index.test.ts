import { describe, expect, it } from 'vitest';
import { createPostgresAdapter } from './index.ts';

// Nothing listens on port 1, so these need no database.
const unreachable = 'postgres://app:app@127.0.0.1:1/app';

describe('a database that cannot be reached', () => {
  it('is reported as unavailable when a table version is asked', async () => {
    const adapter = createPostgresAdapter(unreachable);
    await expect(adapter.tableVersion('product')).rejects.toMatchObject({
      name: 'AdapterError',
      kind: 'unavailable',
    });
    await adapter.close();
  });
});
