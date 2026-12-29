import knex from 'knex';
import { describe, expect, it, vi } from 'vitest';
import { createSandbox } from './testing.ts';

vi.mock(import('../migrate/migrate.ts'), () => ({
  migrate: () => Promise.reject(new Error('broken migration')),
}));

const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('createSandbox', () => {
  it('leaves no transaction open when the migration fails', async () => {
    await expect(createSandbox(url ?? '')).rejects.toThrow('broken migration');
    const db = knex({ client: 'pg', connection: url ?? '' });
    try {
      const open: { rows: unknown[] } = await db.raw(
        `select pid from pg_stat_activity
          where datname = current_database() and state like 'idle in transaction%'`,
      );
      expect(open.rows).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
