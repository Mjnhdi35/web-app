// What changed in the working tree, and whether `pnpm run verify` has passed on it.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const codeDirs = /^(apps|packages|scripts|tooling|\.claude\/hooks)\//;
const codeFiles = new Set([
  '.prettierrc.json',
  'eslint.config.js',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'vitest.config.ts',
]);
const stampPath = '.logs/verified';

function gitPaths(root: string, ...args: string[]): string[] {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
}

function isCode(path: string): boolean {
  return codeFiles.has(path) || (codeDirs.test(path) && !path.endsWith('.md'));
}

/** Code files that differ from HEAD, including new ones. */
export function changedCode(root: string): string[] {
  const paths = [
    ...gitPaths(root, 'diff', '--name-only', '-z', 'HEAD'),
    ...gitPaths(root, 'ls-files', '-z', '--others', '--exclude-standard'),
  ];
  return paths.filter(isCode);
}

function hashWorkspace(root: string): string {
  const hash = createHash('sha256');
  const paths = gitPaths(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
  // Only code, so that editing a document does not ask for the tests again.
  for (const path of paths.filter(isCode).sort()) {
    const file = join(root, path);
    if (existsSync(file)) hash.update(`${path}\0`).update(readFileSync(file)).update('\0');
  }
  return hash.digest('hex');
}

export function markVerified(root: string, hash = hashWorkspace(root)): void {
  mkdirSync(join(root, '.logs'), { recursive: true });
  writeFileSync(join(root, stampPath), hash);
}

export function isVerified(root: string): boolean {
  const stamp = join(root, stampPath);
  return existsSync(stamp) && readFileSync(stamp, 'utf8') === hashWorkspace(root);
}

export { hashWorkspace };
