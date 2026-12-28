import { createPostgresAdapter } from '@web-app/adapter-postgres';
import { readDatabaseUrl } from '../config.ts';

const adapter = createPostgresAdapter(readDatabaseUrl(process.env));
try {
  const applied = await adapter.migrate();
  console.log(applied.length > 0 ? `applied: ${applied.join(', ')}` : 'nothing to migrate');
} finally {
  await adapter.close();
}
