// The SDK against the built API: an answer that changes shape fails here.
import { randomBytes } from 'node:crypto';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { createClient } from '@web-app/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Program } from './programs.ts';

const url = process.env['DATABASE_URL'];
const password = randomBytes(12).toString('hex');
const email = 'ann@example.test';

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('the SDK', () => {
  let database: { url: string; drop: () => Promise<void> };
  let server: Program | undefined;
  let baseUrl: string;
  let adminToken: string;

  beforeAll(async () => {
    database = await createScratchDatabase(url ?? '');
    const api = await startApi(database.url);
    server = api;
    baseUrl = api.url;
    adminToken = api.token;
  });

  afterAll(async () => {
    await server?.stop();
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
