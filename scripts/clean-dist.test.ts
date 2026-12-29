import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = resolve('scripts/clean-dist.ts');

describe('clean-dist', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'clean-'));
    mkdirSync(join(root, 'dist/old'), { recursive: true });
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'dist/old/gone.js'), '');
    writeFileSync(join(root, 'src/kept.ts'), '');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('removes the old build of the package it runs in, and nothing else', () => {
    const result = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });

    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'dist'))).toBe(false);
    expect(existsSync(join(root, 'src/kept.ts'))).toBe(true);
  });
});
