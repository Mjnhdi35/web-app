import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Manifest {
  readonly name: string;
  readonly exports: Record<string, unknown>;
}

const manifests = readdirSync('packages').map((directory) => {
  const folder = join('packages', directory);
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- our own manifests
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Manifest;
  return { folder, ...manifest };
});

// From the API's folder, plain Node resolves each name to the built files, as `start` does.
const specifiers = manifests.flatMap(({ name, exports }) =>
  Object.keys(exports).map((key) => name + key.slice(1)),
);

describe('the built packages', () => {
  it.each(specifiers)('%s loads from its build', (specifier) => {
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', `await import(${JSON.stringify(specifier)});`],
      { cwd: resolve('apps/api'), encoding: 'utf8' },
    );

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
