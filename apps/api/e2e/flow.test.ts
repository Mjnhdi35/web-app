// The first-run flow of the use cases UC1 to UC11, against the built programs over HTTP.
// The tests share one database and one server, and each builds on the ones before it.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from '@web-app/adapter-postgres/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const built = (file: string) => fileURLToPath(new URL(`../dist/${file}`, import.meta.url));
const adminToken = randomBytes(32).toString('hex');
const password = randomBytes(12).toString('hex');
const email = 'ann@example.test';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function textOf(value: unknown, key: string): string {
  const found = isObject(value) ? value[key] : undefined;
  if (typeof found !== 'string') throw new Error(`no ${key} in ${JSON.stringify(value)}`);
  return found;
}

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

async function run(file: string, env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [built(file)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const collect = (chunk: Buffer) => (output += chunk.toString());
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  await once(child, 'close');
  return { code: child.exitCode, output };
}

describe('the first run', () => {
  let database: { url: string; drop: () => Promise<void> };
  let env: NodeJS.ProcessEnv;
  let server: ChildProcess | undefined;
  let base: string;
  let serverErrors = '';

  beforeAll(async () => {
    database = await createScratchDatabase(process.env['DATABASE_URL'] ?? '');
    const port = await freePort();
    base = `http://127.0.0.1:${String(port)}`;
    env = {
      ...process.env,
      DATABASE_URL: database.url,
      PORT: String(port),
      ADMIN_TOKEN: adminToken,
    };
  });

  afterAll(async () => {
    if (server !== undefined && server.exitCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await database.drop();
  });

  async function call(method: string, path: string, bearer: string, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(bearer === '' ? {} : { authorization: `Bearer ${bearer}` }),
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  const admin = (method: string, path: string, body?: unknown) =>
    call(method, path, adminToken, body);

  const planOf = (changes: unknown[]) => admin('POST', '/system/schema/plan', { changes });

  async function change(...changes: unknown[]) {
    const plan = await planOf(changes);
    if (plan.status !== 200) return plan;
    return admin('POST', '/system/schema/apply', { plan: plan.answer });
  }

  const refusal = (status: number, part: string) => {
    const message: unknown = expect.stringContaining(part);
    return { status, answer: { error: { message } } };
  };

  const column = (name: string, type: string, is_nullable = true) => ({ name, type, is_nullable });
  const signIn = (secret: string) =>
    call('POST', '/system/auth/sign-in', '', { email, password: secret });

  let session = '';
  let machine = '';

  it('UC1 installs: migrates an empty database and starts', async () => {
    const early = await run('main.js', env);
    expect(early.output).toContain('the database lacks 001-baseline');
    expect(early.code).toBe(1);

    const migrated = await run('commands/migrate.js', env);
    expect(migrated.output).toContain('001-baseline');
    expect(migrated.code).toBe(0);

    server = spawn(process.execPath, [built('main.js')], {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    server.stderr?.on('data', (chunk: Buffer) => (serverErrors += chunk.toString()));
    let status: number | undefined;
    for (let attempt = 0; status === undefined && attempt < 100; attempt += 1) {
      try {
        ({ status } = await call('GET', '/health', ''));
      } catch {
        await sleep(100);
      }
    }
    expect(status).toBe(200);
  });

  it('UC1 refuses to start without the administrator token', async () => {
    const refused = await run('main.js', { ...env, ADMIN_TOKEN: '' });
    expect(refused.code).not.toBe(0);
    expect(refused.output).toContain('ADMIN_TOKEN');
  });

  it('UC3 creates tables and refuses a reserved name', async () => {
    const created = await change(
      { kind: 'create_table', table: 'category', columns: [column('label', 'string', false)] },
      {
        kind: 'create_table',
        table: 'product',
        columns: [column('title', 'string', false), column('note', 'string')],
      },
    );
    expect(created.status).toBe(200);
    const refused = await change({ kind: 'create_table', table: 'sys_mine', columns: [] });
    expect(refused).toMatchObject(refusal(400, 'reserved'));
  });

  it('UC4 changes a table and refuses an unconfirmed loss and a stale plan', async () => {
    const stale = await planOf([
      { kind: 'add_column', table: 'product', column: column('a', 'string') },
    ]);
    await change({ kind: 'add_column', table: 'product', column: column('price', 'integer') });
    const late = await admin('POST', '/system/schema/apply', { plan: stale.answer });
    expect(late).toMatchObject(refusal(409, 'plan again'));

    await admin('POST', '/system/data/category', {
      records: [{ label: 'drinks' }, { label: 'food' }],
    });
    await admin('POST', '/system/data/product', {
      records: [
        { title: 'tea', note: 'green', price: 3 },
        { title: 'cake', note: 'plain', price: 5 },
      ],
    });
    const loss = await change({ kind: 'delete_column', table: 'product', column: 'note' });
    expect(loss).toMatchObject(refusal(409, 'loses data'));
  });

  it('UC5 relates tables and refuses a missing target', async () => {
    const related = await change({
      kind: 'add_reference',
      table: 'product',
      name: 'category',
      target: 'category',
      reverseName: 'products',
      is_nullable: true,
    });
    expect(related.status).toBe(200);
    const linked = await admin('PATCH', '/system/data/product/1', { category_id: 1 });
    expect(linked.status).toBe(200);
    const refused = await change({
      kind: 'add_reference',
      table: 'product',
      name: 'maker',
      target: 'nowhere',
      is_nullable: true,
    });
    expect(refused.status).toBe(404);
  });

  it('UC6 makes a column unique and refuses repeated values', async () => {
    const unique = (table: string, name: string) => ({
      kind: 'add_constraint',
      table,
      constraint: { kind: 'unique', columns: [name] },
    });
    expect((await change(unique('product', 'title'))).status).toBe(200);
    await admin('POST', '/system/data/category', { records: [{ label: 'food' }] });
    expect(await change(unique('category', 'label'))).toMatchObject(refusal(400, 'repeat'));
  });

  it('UC7 reads definitions and history and refuses an unknown table', async () => {
    const table = await admin('GET', '/system/schema/tables/product');
    expect(table.status).toBe(200);
    expect(JSON.stringify(table.answer)).toContain('category_id');
    const history = await admin('GET', '/system/schema/changes');
    expect(history.status).toBe(200);
    expect((await admin('GET', '/system/schema/tables/nowhere')).status).toBe(404);
  });

  it('UC8 creates a user and a token and refuses a short password and a taken email', async () => {
    expect((await admin('POST', '/system/users', { email, password })).status).toBe(201);
    const short = await admin('POST', '/system/users', {
      email: 'bo@example.test',
      password: 'short',
    });
    expect(short.status).toBe(400);
    expect((await admin('POST', '/system/users', { email, password })).status).toBe(409);
    const issued = await admin('POST', '/system/users/1/tokens', { name: 'job' });
    expect(issued.status).toBe(201);
    machine = textOf(issued.answer, 'token');
  });

  it('UC9 creates a role and refuses to grant a system table', async () => {
    expect((await admin('POST', '/system/roles', { name: 'member' })).status).toBe(201);
    const grants = ['product/read', 'product/create', 'product/update', 'category/read'];
    for (const grant of grants) {
      expect((await admin('PUT', `/system/roles/1/permissions/${grant}`, {})).status).toBe(204);
    }
    expect((await admin('PUT', '/system/users/1/role', { roleId: 1 })).status).toBe(204);
    const refused = await admin('PUT', '/system/roles/1/permissions/sys_users/read', {});
    expect(refused).toMatchObject(refusal(400, 'not granted'));
  });

  it('UC2 signs in and out and refuses a wrong password', async () => {
    expect((await signIn(`${password}x`)).status).toBe(401);
    const first = textOf((await signIn(password)).answer, 'token');
    expect((await call('GET', '/system/auth/me', first)).status).toBe(200);
    expect((await call('POST', '/system/auth/sign-out', first)).status).toBe(204);
    expect((await call('GET', '/system/auth/me', first)).status).toBe(401);
    session = textOf((await signIn(password)).answer, 'token');
  });

  it('UC10 reads records and refuses a table without a grant', async () => {
    for (const bearer of [session, machine]) {
      const read = await call('POST', '/system/data/product/query', bearer, {
        filter: { column: 'price', op: 'gt', value: 2 },
        sort: [{ field: 'price', descending: true }],
        include: { category: {} },
      });
      expect(read.status).toBe(200);
      expect(read.answer).toMatchObject({
        data: [{ title: 'cake' }, { title: 'tea', category: { label: 'drinks' } }],
      });
    }
    expect((await call('GET', '/system/data/sys_users', session)).status).toBe(403);
  });

  it('UC11 writes records and refuses what is not granted or not valid', async () => {
    const created = await call('POST', '/system/data/product', session, {
      records: [{ title: 'juice', price: 4 }],
    });
    expect(created.status).toBe(201);
    expect((await call('PATCH', '/system/data/product/1', session, { price: 6 })).status).toBe(200);
    const invalid = await call('POST', '/system/data/product', session, {
      records: [{ title: 7 }],
    });
    expect(invalid.status).toBe(400);
    expect((await call('DELETE', '/system/data/product/1', session)).status).toBe(403);
    expect(await admin('DELETE', '/system/data/category/1')).toMatchObject(
      refusal(400, 'referred'),
    );
    expect((await admin('DELETE', '/system/data/product/2')).status).toBe(200);
  });

  it('logs no errors', () => {
    expect(serverErrors).toBe('');
  });
});

describe('a start with AUTO_MIGRATE', () => {
  it('sets up an empty database by itself and serves', async () => {
    const database = await createScratchDatabase(process.env['DATABASE_URL'] ?? '');
    const port = await freePort();
    const child = spawn(process.execPath, [built('main.js')], {
      env: {
        ...process.env,
        DATABASE_URL: database.url,
        PORT: String(port),
        ADMIN_TOKEN: adminToken,
        AUTO_MIGRATE: 'true',
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const closed = once(child, 'close');
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    try {
      for (let attempt = 0; !output.includes('listening') && attempt < 100; attempt += 1) {
        await sleep(100);
      }
      expect(output).toContain(
        'applied: 001-baseline, 002-schema-history-names, 003-boolean-column-names, 004-field-options, 005-token-and-link-names, 006-schema-change-relations',
      );
      const health = await fetch(`http://127.0.0.1:${String(port)}/health`);
      expect(health.status).toBe(200);
    } finally {
      child.kill();
      await closed;
      await database.drop();
    }
  });
});
