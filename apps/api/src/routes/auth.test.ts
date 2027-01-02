import { once } from 'node:events';
import type { Server } from 'node:http';
import { createSandbox } from '@web-app/adapter-postgres/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from '@web-app/validation';
import { createApp } from '../http/app.ts';
import { addApiRoutes } from './api.ts';
import { createServices } from '../services.ts';

const url = process.env['DATABASE_URL'];
const adminToken = 'test-token-that-is-long-enough-0123';
const email = 'ann@example.test';
const password = 'correct horse battery';
const issued = z.object({ token: z.string(), id: z.int().optional() });

// Needs a real PostgreSQL.
describe.skipIf(url === undefined)('users and authentication', () => {
  let server: Server;
  let base: string;
  let discard: () => Promise<void>;
  let time: Date;

  beforeEach(async () => {
    const sandbox = await createSandbox(url ?? '');
    discard = sandbox.discard;
    time = new Date('2026-01-01T00:00:00Z');
    const services = createServices(sandbox.adapter, { sessionDays: 7, now: () => time });
    const app = createApp(
      {
        adminToken,
        log: () => undefined,
        auth: services.auth,
        trustedProxies: ['loopback'],
      },
      addApiRoutes(services),
    );
    server = app.listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');
    base = `http://127.0.0.1:${String(address.port)}`;
    await expect(call('POST', '/system/users', { email, password })).resolves.toEqual({
      status: 201,
      answer: { id: 1 },
    });
  });

  afterEach(async () => {
    server.close();
    await discard();
  });

  async function call(
    method: string,
    path: string,
    body?: unknown,
    token = adminToken,
    address?: string,
  ) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token === '' ? {} : { authorization: `Bearer ${token}` }),
        'content-type': 'application/json',
        ...(address === undefined ? {} : { 'x-forwarded-for': address }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const answer: unknown = text === '' ? undefined : JSON.parse(text);
    return { status: response.status, answer };
  }

  const signIn = (body: object = { email, password }, address?: string) =>
    call('POST', '/system/auth/sign-in', body, '', address);
  const session = async () => issued.parse((await signIn()).answer).token;
  const me = (token: string) => call('GET', '/system/auth/me', undefined, token);

  it('signs in, reads the own record and signs out', async () => {
    const token = await session();
    await expect(me(token)).resolves.toEqual({
      status: 200,
      answer: { id: 1, email, is_disabled: false, is_administrator: false },
    });
    await expect(call('POST', '/system/auth/sign-out', undefined, token)).resolves.toMatchObject({
      status: 204,
    });
    await expect(me(token)).resolves.toMatchObject({ status: 401 });
  });

  it('refuses a sign-in with text the database cannot hold', async () => {
    await expect(signIn({ email: 'a\u0000@example.test', password })).resolves.toMatchObject({
      status: 400,
    });
  });

  it('accepts the email in any case', async () => {
    await expect(signIn({ email: 'ANN@example.test', password })).resolves.toMatchObject({
      status: 200,
    });
  });

  it('answers an unknown email and a wrong password alike', async () => {
    const wrong = await signIn({ email, password: 'wrong password' });
    expect(wrong.status).toBe(401);
    await expect(signIn({ email: 'no@example.test', password })).resolves.toEqual(wrong);
  });

  it.each([
    ['GET', '/system/data/sys_users'],
    ['GET', '/system/schema/tables'],
    ['POST', '/system/users'],
    ['POST', '/system/users/1/tokens'],
  ])('refuses %s %s to a signed-in user', async (method, path) => {
    await expect(call(method, path, undefined, await session())).resolves.toMatchObject({
      status: 403,
    });
  });

  it('refuses a session after it expires', async () => {
    const token = await session();
    time = new Date('2026-01-08T00:00:01Z');
    await expect(me(token)).resolves.toMatchObject({ status: 401 });
  });

  it('refuses an address for 15 minutes after 10 failures, also when they come at once', async () => {
    const wrong = { email, password: 'wrong one' };
    await Promise.all(Array.from({ length: 15 }, () => signIn(wrong, '203.0.113.7')));
    const { answer } = await call('GET', '/system/data/sys_sign_in_attempts/1');
    expect(answer).toMatchObject({ user_id: 1, address: '203.0.113.7', failures: 10 });
    const right = { email, password };
    await expect(signIn(right, '203.0.113.7')).resolves.toMatchObject({ status: 401 });
    // A stranger who guesses does not lock the owner of the account out.
    await expect(signIn(right, '203.0.113.8')).resolves.toMatchObject({ status: 200 });
    time = new Date('2026-01-01T00:15:01Z');
    await expect(signIn(right, '203.0.113.7')).resolves.toMatchObject({ status: 200 });
    await expect(call('GET', '/system/data/sys_sign_in_attempts')).resolves.toMatchObject({
      answer: { data: [] },
    });
  });

  it('believes only the address that the nearest proxy saw', async () => {
    await signIn({ email, password: 'wrong one' }, '198.51.100.1, 203.0.113.7');
    await expect(call('GET', '/system/data/sys_sign_in_attempts/1')).resolves.toMatchObject({
      answer: { address: '203.0.113.7' },
    });
  });

  it.each([
    ['is_disabled', { is_disabled: true }],
    ['given a new password', { password: 'another long password' }],
  ])('ends the sessions of a user who is %s', async (_case, change) => {
    const token = await session();
    await expect(call('PATCH', '/system/users/1', change)).resolves.toMatchObject({ status: 204 });
    await expect(me(token)).resolves.toMatchObject({ status: 401 });
    await expect(signIn()).resolves.toMatchObject({ status: 401 });
  });

  it('issues a machine token that can be revoked and can expire', async () => {
    const make = async (body: object) =>
      issued.parse((await call('POST', '/system/users/1/tokens', body)).answer);
    const lasting = await make({ name: 'ci' });
    const short = await make({ name: 'job', expiresAt: '2026-01-02T00:00:00Z' });
    time = new Date('2026-02-01T00:00:00Z');
    await expect(me(lasting.token)).resolves.toMatchObject({ status: 200 });
    await expect(me(short.token)).resolves.toMatchObject({ status: 401 });
    await expect(call('DELETE', `/system/tokens/${String(lasting.id)}`)).resolves.toMatchObject({
      status: 204,
    });
    await expect(me(lasting.token)).resolves.toMatchObject({ status: 401 });
  });

  it('never returns a password hash or token digest, nor lets one be searched', async () => {
    await session();
    await call('POST', '/system/users/1/tokens', { name: 'ci' });
    for (const table of ['sys_users', 'sys_sessions', 'sys_api_tokens']) {
      const { answer } = await call('GET', `/system/data/${table}`);
      expect(JSON.stringify(answer)).not.toMatch(/password_hash|token_digest/);
    }
    const filter = { column: 'password_hash', op: 'gt', value: 'a' };
    await expect(call('POST', '/system/data/sys_users/query', { filter })).resolves.toMatchObject({
      status: 400,
    });
    const sort = [{ field: 'token_digest' }];
    await expect(
      call('POST', '/system/data/sys_api_tokens/query', { sort }),
    ).resolves.toMatchObject({
      status: 400,
    });
  });

  it.each([
    ['a second user with the email', { email: 'Ann@example.test', password }, 409],
    ['a short password', { email: 'bo@example.test', password: 'short' }, 400],
    ['an email that is none', { email: 'bo', password }, 400],
  ])('refuses %s', async (_case, body, status) => {
    await expect(call('POST', '/system/users', body)).resolves.toMatchObject({ status });
  });
});
