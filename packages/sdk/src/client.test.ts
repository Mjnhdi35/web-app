import { describe, expect, it } from 'vitest';
import { createClient } from './client.ts';
import { ApiError } from './errors.ts';

interface Sent {
  readonly url: string;
  readonly method: string | undefined;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

function clientAnswering(status: number, text: string, token?: string) {
  const sent: Sent[] = [];
  const fake: typeof fetch = (input, init) => {
    sent.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method,
      authorization: new Headers(init?.headers).get('authorization') ?? undefined,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return Promise.resolve(new Response(status === 204 ? null : text, { status }));
  };
  const options = { baseUrl: 'http://api.test/', fetch: fake };
  const client = createClient(token === undefined ? options : { ...options, token });
  return { client, sent };
}

const json = (status: number, body: unknown, token?: string) =>
  clientAnswering(status, JSON.stringify(body), token);

describe('requests', () => {
  it('signs in without a token', async () => {
    const answer = { token: 't', expiresAt: '2027-01-01T00:00:00.000Z' };
    const { client, sent } = json(200, answer);
    await expect(client.auth.signIn('a@b.test', 'password1')).resolves.toEqual(answer);
    expect(sent).toEqual([
      {
        url: 'http://api.test/system/auth/sign-in',
        method: 'POST',
        authorization: undefined,
        body: { email: 'a@b.test', password: 'password1' },
      },
    ]);
  });

  it('sends the token and the page of a list', async () => {
    const { client, sent } = json(200, { data: [{ id: 1 }], total: 9 }, 'abc');
    const found = await client.records.list('product', { limit: 1, offset: 2, total: true });
    expect(found).toEqual({ data: [{ id: 1 }], total: 9 });
    expect(sent[0]?.url).toBe('http://api.test/system/data/product?limit=1&offset=2&total=true');
    expect(sent[0]?.authorization).toBe('Bearer abc');
  });

  it('sends the key of a create as a header', async () => {
    const headers: Headers[] = [];
    const client = createClient({
      baseUrl: 'http://api.test',
      fetch: (_url, init) => {
        headers.push(new Headers(init?.headers));
        return Promise.resolve(new Response('{"ids":[1]}', { status: 201 }));
      },
    });
    await client.records.create('product', [{}], 'one-save-1');
    await client.records.create('product', [{}]);
    expect(headers.map((sent) => sent.get('idempotency-key'))).toEqual(['one-save-1', null]);
  });

  it('puts the target and the values of an update side by side', async () => {
    const { client, sent } = json(200, { ids: [3] });
    await expect(client.records.update('product', { ids: [3] }, { name: 'n' })).resolves.toEqual([
      3,
    ]);
    expect(sent[0]?.method).toBe('PATCH');
    expect(sent[0]?.body).toEqual({ ids: [3], values: { name: 'n' } });
  });

  it('accepts an answer without a body', async () => {
    const { client, sent } = clientAnswering(204, '');
    await client.roles.grant(2, 'product', 'read', { fields: ['name'] });
    expect(sent[0]?.url).toBe('http://api.test/system/roles/2/permissions/product/read');
  });

  it.each(['..', '.', ''])('refuses %j as a table name before sending', async (name) => {
    const { client, sent } = json(200, {});
    await expect(client.records.get(name, 1)).rejects.toThrow(ApiError);
    expect(sent).toEqual([]);
  });

  it('keeps a slash in a name inside its segment', async () => {
    const { client, sent } = json(200, { id: 1 });
    await client.records.get('a/b', 1);
    expect(sent[0]?.url).toBe('http://api.test/system/data/a%2Fb/1');
  });
});

describe('failures', () => {
  it('carries the status, message and fields of a refusal', async () => {
    const fields = [{ path: '0.name', message: 'is required' }];
    const { client } = json(400, { error: { message: '0.name: is required', fields } });
    await expect(client.records.create('product', [{}])).rejects.toMatchObject({
      status: 400,
      message: '0.name: is required',
      fields,
    });
  });

  it('keeps the status when the body is not the API error', async () => {
    const { client } = json(502, { message: 'proxy' });
    await expect(client.auth.me()).rejects.toMatchObject({ status: 502, message: 'HTTP 502' });
  });

  it.each(['<html>', '{"data":1}'])('refuses the unexpected answer %j', async (text) => {
    const { client } = clientAnswering(200, text);
    await expect(client.records.list('product')).rejects.toMatchObject({
      status: 200,
      message: 'unexpected answer from the API',
    });
  });

  it('answers status 0 when there is no connection', async () => {
    const client = createClient({
      baseUrl: 'http://api.test',
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    await expect(client.auth.me()).rejects.toMatchObject({ status: 0 });
  });
});
