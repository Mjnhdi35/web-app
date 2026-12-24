import { describe, expect, it } from 'vitest';
import { smoke } from './smoke.ts';

const server = (before = '', body = '{"status":"ok"}') => [
  '-e',
  `${before};require('node:http').createServer((q, r) => r.end('${body}')).listen(process.env.PORT)`,
];

describe('smoke', () => {
  it('finds no problem in a healthy server', async () => {
    expect(await smoke(server())).toEqual([]);
  });

  it('reports a process that exits instead of serving', async () => {
    const problems = await smoke(['-e', 'throw new Error("boom")']);
    expect(problems.join('\n')).toContain('boom');
  });

  it('reports anything written to stderr', async () => {
    const problems = await smoke(server('console.error("deprecated thing")'));
    expect(problems.join('\n')).toContain('deprecated thing');
  });

  it('reports a wrong health response', async () => {
    const problems = await smoke(server('', '{"status":"down"}'));
    expect(problems.join('\n')).toContain('down');
  });

  it('gives up on a process that never listens', async () => {
    const problems = await smoke(['-e', 'setInterval(() => {}, 1000)'], 500);
    expect(problems.join('\n')).toContain('no answer');
  });
});
