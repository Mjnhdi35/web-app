import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { devEnvironment } from './dev.ts';

describe('devEnvironment', () => {
  it('makes up an administrator token only when asked', () => {
    const made = devEnvironment({ PORT: '3000' }, ['--random-token']);

    expect(made['ADMIN_TOKEN']).toMatch(/^[0-9a-f]{64}$/);
    expect(made['PORT']).toBe('3000');
    // A variable set here would win over the configured one.
    expect(devEnvironment({}, [])['ADMIN_TOKEN']).toBeUndefined();
  });

  it('keeps a token the shell already has', () => {
    expect(devEnvironment({ ADMIN_TOKEN: 'mine' }, ['--random-token'])['ADMIN_TOKEN']).toBe('mine');
  });
});

describe('the watched packages', () => {
  it.each(['packages/sdk', 'packages/fields', 'packages/validation'])(
    '%s rebuilds with the configuration it is built with',
    (folder) => {
      expect(readFileSync(`${folder}/package.json`, 'utf8')).toContain(
        '"watch": "tsc -p tsconfig.build.json --watch',
      );
    },
  );

  it.each(['apps/api', 'apps/admin'])('%s starts with the others', (folder) => {
    expect(readFileSync(`${folder}/package.json`, 'utf8')).toContain('"watch":');
  });
});
