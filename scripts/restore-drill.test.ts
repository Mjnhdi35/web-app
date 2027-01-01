import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseServer, differences, restoreDrill, type DatabaseServer } from './restore-drill.ts';
import { freePort } from './smoke.ts';

const url = process.env['DATABASE_URL'];

describe('comparing row counts', () => {
  it('names every table that differs, is missing or is new', () => {
    const source = new Map([
      ['public.a', 2],
      ['public.b', 1],
      ['public.c', 0],
    ]);
    const restored = new Map([
      ['public.a', 1],
      ['public.c', 0],
      ['public.d', 0],
    ]);

    expect(differences(source, restored)).toEqual([
      'public.a: 2 rows, 1 restored',
      'public.b: 1 rows, not restored',
      'public.d: not in the source',
    ]);
    expect(differences(source, source)).toEqual([]);
  });
});

/** Starts the built API on the database, which creates the system tables, and stops it. */
async function migrate(databaseUrl: string): Promise<void> {
  const port = await freePort();
  const child = spawn(process.execPath, ['apps/api/dist/main.js'], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      ADMIN_TOKEN: randomBytes(32).toString('hex'),
      AUTO_MIGRATE: 'true',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const closed = once(child, 'close');
  while (!output.includes('listening') && child.exitCode === null) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill();
  await closed;
}

// Needs a real PostgreSQL in a container, as both compose.yaml and CI run it.
describe.skipIf(url === undefined)('the restore drill', { timeout: 60_000 }, () => {
  let server: DatabaseServer;
  const name = `drill_source_${randomBytes(6).toString('hex')}`;
  const sourceUrl = () => {
    const source = new URL(url ?? '');
    source.pathname = name;
    return source.href;
  };

  beforeAll(async () => {
    server = databaseServer(url ?? '');
    server.create(name);
    await migrate(sourceUrl());
    server.sql(name, "create table note (title text); insert into note values ('tea'), ('cup')");
  }, 60_000);

  afterAll(() => {
    server.drop(name);
  });

  it('restores into a database of its own, reads it through the API and removes it', async () => {
    const result = await restoreDrill(sourceUrl());

    expect(result.problems).toEqual([]);
    expect(result.tables.get('public.note')).toBe(2);
    expect(result.tables.get('public.sys_tables')).toBeGreaterThan(0);
    const left = server.sql(
      name,
      `select count(*) from pg_database where datname = '${result.database}'`,
    );
    expect(left).toBe('0');
  });

  it('reports a restored database the API cannot serve', async () => {
    const bare = `${name}_bare`;
    server.create(bare);
    try {
      const source = new URL(sourceUrl());
      source.pathname = bare;

      const result = await restoreDrill(source.href);

      expect(result.problems.join('\n')).toContain('the API');
    } finally {
      server.drop(bare);
    }
  });

  it('refuses a source that is not there', async () => {
    const source = new URL(sourceUrl());
    source.pathname = `${name}_missing`;

    await expect(restoreDrill(source.href)).rejects.toThrow('does not exist');
  });
});
