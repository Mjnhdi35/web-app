import { randomBytes } from 'node:crypto';
import knex from 'knex';

/** An empty database of its own, for a test that runs the built programs against it. */
export async function createScratchDatabase(
  url: string,
): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `e2e_${randomBytes(6).toString('hex')}`;
  const server = knex({ client: 'pg', connection: url });
  try {
    await server.raw('create database ??', [name]);
  } catch (error) {
    await server.destroy();
    throw error;
  }
  const own = new URL(url);
  own.pathname = name;
  const drop = async () => {
    try {
      // A program the test stopped may not have closed its connections yet.
      await server.raw('drop database ?? with (force)', [name]);
    } finally {
      await server.destroy();
    }
  };
  return { url: own.href, drop };
}
