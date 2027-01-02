import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Manifest {
  readonly name: string;
  readonly exports: Record<string, unknown>;
  readonly scripts: Record<string, string>;
}

const folders = readdirSync('packages', { withFileTypes: true }).filter((e) => e.isDirectory());
const manifests = folders.map(({ name: directory }) => {
  const folder = join('packages', directory);
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- our own manifests
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Manifest;
  return { folder, ...manifest };
});

// A package without a build ships its source to a bundler, which plain Node cannot load.
const built = manifests.filter(({ scripts }) => scripts['build'] !== undefined);

// From its own folder, plain Node resolves each name to the built files, as `start` does.
const specifiers = built.flatMap(({ folder, name, exports }) =>
  Object.keys(exports).map((key) => ({ folder, specifier: name + key.slice(1) })),
);

describe('the built packages', () => {
  it.each(specifiers)('$specifier loads from its build', ({ folder, specifier }) => {
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', `await import(${JSON.stringify(specifier)});`],
      { cwd: resolve(folder), encoding: 'utf8' },
    );

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
