import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { readSystemModel } from '@web-app/core';
import { readDatabaseUrl } from './config.ts';

const tables = await readSystemModel();
const adapter = createPostgresAdapter(readDatabaseUrl(process.env));
try {
  const created = await adapter.createSystemTables(tables);
  console.log(created ? 'system tables created' : 'system tables exist; nothing changed');
} finally {
  await adapter.close();
}
