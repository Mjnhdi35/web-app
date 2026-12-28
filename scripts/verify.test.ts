import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runSteps } from './verify.ts';
import { changedCode, markVerified } from './workspace-state.ts';

let root: string;
const hook = resolve('.claude/hooks/require-verify.ts');

const git = (...args: string[]) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root });
const write = (path: string, content: string) => {
  writeFileSync(join(root, path), content);
};
const stop = (input: object = {}) =>
  spawnSync(process.execPath, [hook], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'verify-'));
  mkdirSync(join(root, 'apps'));
  mkdirSync(join(root, 'docs'));
  write('.gitignore', '.logs/\n');
  write('apps/a.ts', 'export const a = 1;\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('runSteps', () => {
  const node = (code: string) => `node -e "${code}"`;

  it('stops at the first failure and prints only the end of its output', () => {
    const result = runSteps(
      [
        { name: 'ok', command: node('0') },
        { name: 'bad', command: node('for(let i=0;i<100;i++)console.log(i);process.exit(3)') },
        { name: 'never', command: node('0') },
      ],
      root,
    );
    expect(result.passed).toBe(false);
    expect(result.report).toContain('bad: exit 3');
    expect(result.report).not.toContain('never');
    expect(result.report.split('\n').length).toBeLessThanOrEqual(34);
    expect(readFileSync(join(root, '.logs/bad.log'), 'utf8')).toMatch(/^0$/m);
  });

  it('gives one line per step when all pass', () => {
    const result = runSteps(
      [{ name: 'test', command: node("console.log('  Tests  7 passed (7)')") }],
      root,
    );
    expect(result.passed).toBe(true);
    expect(result.report).toMatch(/^test: exit 0 \(\d+\.\ds\) Tests {2}7 passed \(7\)$/);
  });

  it('fails a run with skipped tests even when the step exits 0', () => {
    const result = runSteps(
      [
        { name: 'test', command: node("console.log('  Tests  7 passed | 2 skipped (9)')") },
        { name: 'never', command: node('0') },
      ],
      root,
    );
    expect(result.passed).toBe(false);
    expect(result.report).toContain('2 skipped');
    expect(result.report).toContain('docker compose up -d --wait');
    expect(result.report).toContain('DATABASE_URL=');
    expect(result.report).not.toContain('never');
  });
});

describe('changedCode', () => {
  it('counts files under packages/ as code', () => {
    mkdirSync(join(root, 'packages'));
    write('packages/c.ts', '');
    expect(changedCode(root)).toEqual(['packages/c.ts']);
  });

  it('lists changed and new code files, not documents', () => {
    write('docs/note.md', 'x');
    write('apps/README.md', 'x');
    expect(changedCode(root)).toEqual([]);
    write('apps/a.ts', 'export const a = 2;\n');
    write('apps/b.ts', '');
    expect(changedCode(root).sort()).toEqual(['apps/a.ts', 'apps/b.ts']);
  });
});

describe('require-verify hook', () => {
  it('blocks when code changed without a verify run', () => {
    write('apps/a.ts', 'export const a = 2;\n');
    expect(JSON.parse(stop().stdout)).toMatchObject({ decision: 'block' });
  });

  it('allows verified code, and blocks again after another edit', () => {
    write('apps/a.ts', 'export const a = 2;\n');
    markVerified(root);
    expect(stop().stdout).toBe('');
    write('apps/a.ts', 'export const a = 3;\n');
    expect(stop().stdout).toContain('block');
  });

  it('allows a change to documents only', () => {
    write('docs/note.md', 'x');
    expect(stop().stdout).toBe('');
  });

  it('keeps a pass when only documents change after it', () => {
    write('apps/a.ts', 'export const a = 2;\n');
    markVerified(root);
    write('docs/note.md', 'x');
    write('apps/README.md', 'x');
    expect(stop().stdout).toBe('');
  });

  it('does not block twice in a row', () => {
    write('apps/a.ts', 'export const a = 2;\n');
    const result = stop({ stop_hook_active: true });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });
});
