import { describe, expect, it } from 'vitest';
import { readAutoMigrate, readConfig } from './config.ts';

const ADMIN_TOKEN = 'a'.repeat(32);

describe('readConfig', () => {
  it('listens on port 3000 when PORT is unset', () => {
    expect(readConfig({ ADMIN_TOKEN })).toEqual({ port: 3000, adminToken: ADMIN_TOKEN });
  });

  it('takes the port from PORT', () => {
    expect(readConfig({ ADMIN_TOKEN, PORT: '8080' })).toMatchObject({ port: 8080 });
  });

  it.each(['', 'abc', '0', '65536', '80.5'])('rejects PORT=%j', (value) => {
    expect(() => readConfig({ ADMIN_TOKEN, PORT: value })).toThrow('PORT');
  });

  it.each([undefined, '', 'short', `${'a'.repeat(31)} `])('rejects ADMIN_TOKEN=%j', (value) => {
    expect(() => readConfig({ ADMIN_TOKEN: value })).toThrow('ADMIN_TOKEN');
  });
});

describe('readAutoMigrate', () => {
  it.each([
    [undefined, false],
    ['false', false],
    ['true', true],
  ])('reads AUTO_MIGRATE=%j as %j', (value, expected) => {
    expect(readAutoMigrate({ AUTO_MIGRATE: value })).toBe(expected);
  });

  it.each(['', '1', 'yes', 'TRUE'])('rejects AUTO_MIGRATE=%j', (value) => {
    expect(() => readAutoMigrate({ AUTO_MIGRATE: value })).toThrow('AUTO_MIGRATE');
  });
});
