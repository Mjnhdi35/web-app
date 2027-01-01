import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { brokenLayers, coreLayers } from './layers.ts';

describe('the folders of the core', () => {
  it('import only from lower layers', () => {
    const root = join(import.meta.dirname, '../packages/core/src');
    expect(brokenLayers(root, coreLayers)).toEqual([]);
  });
});

describe('brokenLayers', () => {
  const layers = [['low'], ['left', 'right'], ['high']];
  const roots: string[] = [];

  function broken(files: Readonly<Record<string, string>>): string[] {
    const root = mkdtempSync(join(tmpdir(), 'layers-'));
    roots.push(root);
    for (const [name, code] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), code);
    }
    return brokenLayers(root, layers);
  }

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true });
  });

  it('accepts the same folder, a lower layer and the entry', () => {
    const files = {
      'index.ts': "export { a } from './high/a.ts';\n",
      'low/a.ts': 'export const a = 1;\n',
      'high/b.ts': "export const b = 1;\nimport { c } from 'a-package';\n",
      'high/a.ts': "import { a } from '../low/a.ts';\nimport { b } from './b.ts';\n",
    };
    expect(broken(files)).toEqual([]);
  });

  it.each([
    ['a higher layer', "import { a } from '../high/a.ts';\n", '../high/a.ts'],
    ['its own layer', "export type { A } from '../right/a.ts';\n", '../right/a.ts'],
    ['a file outside the folders', "import {\n  a,\n} from '../index.ts';\n", '../index.ts'],
    ['a folder in no layer', "import '../other/a.ts';\n", '../other/a.ts'],
    ['a later import', "const a = await import('../high/a.ts');\n", '../high/a.ts'],
  ])('names an import from %s', (_, code, path) => {
    expect(broken({ 'left/a.ts': code })).toEqual([`left/a.ts imports ${path}`]);
  });

  it('names a file that is in no layer', () => {
    expect(broken({ 'other/a.ts': '', 'loose.ts': '' })).toEqual([
      'loose.ts is on no layer',
      'other/a.ts is on no layer',
    ]);
  });
});
