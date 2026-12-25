/**
 * Run by the test runner before each test file. Schema changes take one lock per database,
 * so test files can only run side by side when each worker has a database of its own.
 */
import knex from 'knex';

const url = process.env['DATABASE_URL'];

const codeOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

if (url !== undefined) {
  const own = new URL(url);
  const name = `${own.pathname.slice(1)}_test_${process.env['VITEST_POOL_ID'] ?? '1'}`;
  own.pathname = name;
  const server = knex({ client: 'pg', connection: url });
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await server.raw('create database ??', [name]);
        break;
      } catch (error) {
        if (codeOf(error) === '42P04') break; // It exists already.
        // Two workers copying the template at once: one has to wait.
        if (codeOf(error) !== '55006' || attempt === 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  } finally {
    await server.destroy();
  }
  process.env['DATABASE_URL'] = own.href;
}
