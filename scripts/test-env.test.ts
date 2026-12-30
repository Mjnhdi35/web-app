import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { loadTestEnv } from './test-env.ts';

const name = 'WEB_APP_TEST_ENV_PROBE';

afterEach(() => {
  Reflect.deleteProperty(process.env, name);
  vi.unstubAllEnvs();
});

function envFile(content: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'env-')), 'probe');
  writeFileSync(file, content);
  return file;
}

test('takes a variable from the file', () => {
  loadTestEnv(envFile(`${name}=from-file\n`));
  expect(process.env[name]).toBe('from-file');
});

test('keeps a variable that is already set', () => {
  vi.stubEnv(name, 'from-shell');
  loadTestEnv(envFile(`${name}=from-file\n`));
  expect(process.env[name]).toBe('from-shell');
});

test('does nothing without the file', () => {
  loadTestEnv(join(tmpdir(), 'no-such-env-file'));
  expect(process.env[name]).toBeUndefined();
});
