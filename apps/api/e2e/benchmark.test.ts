import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../dist/commands/benchmark.js', import.meta.url));
const url = process.env['DATABASE_URL'];

// Needs a real PostgreSQL. A small table: this proves the command, not the speed.
describe.skipIf(url === undefined)('the benchmark', () => {
  it('fills a database of its own and reports the time of each read', () => {
    const result = spawnSync(process.execPath, [script, '2500'], { encoding: 'utf8' });

    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('2500 records');
    expect(result.stdout).toMatch(/page sorted by an indexed field: p50 [\d.]+ ms, p95 [\d.]+ ms/);
    expect(result.status).toBe(0);
  });
});
