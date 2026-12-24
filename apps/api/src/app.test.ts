import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';

describe('GET /health', () => {
  it('reports that the process is up', async () => {
    const server = createApp().listen(0);
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no TCP address');

    const response = await fetch(`http://127.0.0.1:${String(address.port)}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    server.close();
  });
});
