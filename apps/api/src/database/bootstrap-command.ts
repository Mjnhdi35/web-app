import { readFile } from 'node:fs/promises';
import knex from 'knex';
import { readDatabaseUrl } from '../config.ts';
import { createSystemTables } from './bootstrap.ts';
import { parseSchema } from './schema.ts';

const file = new URL('../../bootstrap.json', import.meta.url);
const tables = parseSchema(JSON.parse(await readFile(file, 'utf8')));
const db = knex({ client: 'pg', connection: readDatabaseUrl(process.env) });
try {
  const created = await createSystemTables(db, tables);
  console.log(created ? 'system tables created' : 'system tables exist; nothing changed');
} finally {
  await db.destroy();
}
