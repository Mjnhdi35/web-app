import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { brokenLayers, packageLayers } from './layers.ts';

describe('the packages', () => {
  it('depend only on lower layers', () => {
    expect(brokenLayers(join(import.meta.dirname, '../packages'), packageLayers)).toEqual([]);
  });
});

describe('brokenLayers', () => {
  const layers = [['low'], ['left', 'right', 'adapter-a'], ['high']];
  const roots: string[] = [];

  function broken(packages: Readonly<Record<string, readonly string[]>>): string[] {
    const root = mkdtempSync(join(tmpdir(), 'layers-'));
    roots.push(root);
    for (const [name, used] of Object.entries(packages)) {
      mkdirSync(join(root, name));
      const dependencies = Object.fromEntries(used.map((other) => [other, '*']));
      writeFileSync(join(root, name, 'package.json'), JSON.stringify({ dependencies }));
    }
    return brokenLayers(root, layers);
  }

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true });
  });

  it('accepts a lower layer and packages of others', () => {
    expect(broken({ low: ['express'], high: ['@web-app/low', '@web-app/left'] })).toEqual([]);
  });

  it.each([
    ['a higher layer', 'left', 'high'],
    ['its own layer', 'left', 'right'],
    ['an adapter, which only an app joins', 'high', 'adapter-a'],
  ])('names a dependency on %s', (_, name, used) => {
    expect(broken({ [name]: [`@web-app/${used}`] })).toEqual([`${name} depends on ${used}`]);
  });

  it('names a package on no layer', () => {
    expect(broken({ other: [] })).toEqual(['other is on no layer']);
  });
});
