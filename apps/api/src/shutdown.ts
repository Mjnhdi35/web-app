import type { Server } from 'node:http';

/** Resolves to false when requests still running after `timeoutMs` had to be cut. */
export function shutdown(server: Server, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let finished = true;
    // close() drops only the connections idle right now, not those that go idle later.
    const sweep = setInterval(() => {
      server.closeIdleConnections();
    }, 100);
    const limit = setTimeout(() => {
      finished = false;
      server.closeAllConnections();
    }, timeoutMs);
    server.close((error) => {
      clearInterval(sweep);
      clearTimeout(limit);
      if (error) reject(error);
      else resolve(finished);
    });
  });
}
