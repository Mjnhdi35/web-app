// The SDK against the built API: an answer that changes shape fails here.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const main = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const url = process.env['DATABASE_URL'];
const adminToken = randomBytes(32).toString('hex');
const password = randomBytes(12).toString('hex');
const email = 'ann@example.test';

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the SDK', () => {
  let database: { url: string; drop: () => Promise<void> };
  let server: ChildProcess | undefined;
  let baseUrl: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const port = await freePort();
    baseUrl = `http://127.0.0.1:${String(port)}`;
    server = spawn(process.execPath, [main], {
      env: {
        ...process.env,
        DATABASE_URL: database.url,
        PORT: String(port),
        ADMIN_TOKEN: adminToken,
        AUTO_MIGRATE: 'true',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        if ((await fetch(`${baseUrl}/health`)).ok) return;
      } catch (error) {
        if (server.exitCode !== null) throw error;
      }
      await sleep(100);
    }
    throw new Error('the API did not start');
  });

  afterAll(async () => {
    if (server !== undefined && server.exitCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await database.drop();
  });

  it('reads every answer it declares', async () => {
    const admin = createClient({ baseUrl, token: adminToken });
    const column = { name: 'title', type: 'string', is_nullable: false };
    const plan = await admin.schema.plan([
      { kind: 'create_table', table: 'product', columns: [column] },
    ]);
    const { version } = await admin.schema.apply(plan);
    expect(version).toBeGreaterThan(0);

    expect((await admin.schema.tables()).map((t) => t['name'])).toContain('product');
    expect((await admin.schema.table('product')).columns.map((c) => c.name)).toContain('title');
    expect(await admin.schema.changes()).toHaveLength(1);
    await expect(admin.schema.change(version)).resolves.toHaveProperty('steps');

    const [id = 0] = await admin.records.create('product', [{ title: 'tea' }]);
    await expect(admin.records.get('product', id)).resolves.toMatchObject({ title: 'tea' });
    await expect(admin.records.list('product', { total: true })).resolves.toMatchObject({
      total: 1,
    });
    await expect(admin.records.query('product', { limit: 1 })).resolves.toHaveProperty('data');
    expect(await admin.records.update('product', { ids: [id] }, { title: 'cake' })).toEqual([id]);
    expect(await admin.records.remove('product', { ids: [id] })).toEqual([id]);

    const userId = await admin.users.create({ email, password });
    const roleId = await admin.roles.create({ name: 'member' });
    await admin.roles.grant(roleId, 'product', 'read');
    await admin.users.setRole(userId, roleId);
    const machine = await admin.users.issueToken(userId, { name: 'job' });
    await admin.users.revokeToken(machine.id);

    const { token } = await createClient({ baseUrl }).auth.signIn(email, password);
    const user = createClient({ baseUrl, token });
    await expect(user.auth.me()).resolves.toMatchObject({ email });
    await expect(user.schema.tables()).rejects.toMatchObject({ status: 403 });
    await user.auth.signOut();
    await expect(user.auth.me()).rejects.toMatchObject({ status: 401 });

    await admin.endpoints.create({ name: 'products', table: 'product' });
    await admin.endpoints.setMethod('products', 'get', { is_public: true, fields: ['title'] });
    await admin.endpoints.setMethod('products', 'post', { is_public: true, fields: ['title'] });
    const stranger = createClient({ baseUrl }).endpoint('products');
    const made = await stranger.create({ title: 'open' });
    await expect(stranger.get(made)).resolves.toEqual({ id: made, title: 'open' });
    expect(await stranger.list({ limit: 1 })).toHaveLength(1);
    await expect(stranger.remove(made)).rejects.toMatchObject({ status: 401 });
    await admin.endpoints.removeMethod('products', 'post');
    await admin.endpoints.remove('products');

    await admin.roles.revoke(roleId, 'product', 'read');
    await admin.users.removeRole(userId);
    await admin.users.update(userId, { is_disabled: true });
    await admin.roles.remove(roleId);
  });
});
