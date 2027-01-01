import { describe, expect, it } from 'vitest';
import {
  readAutoMigrate,
  readConfig,
  readCorsOrigins,
  readDatabaseLimits,
  readDrainSeconds,
  readTrustedProxies,
  readWebUrl,
} from './config.ts';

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

describe('readDatabaseLimits', () => {
  it('has safe values when nothing is set, and takes others', () => {
    expect(readDatabaseLimits({})).toEqual({ pool: 10, statementSeconds: 15 });
    expect(readDatabaseLimits({ DATABASE_POOL: '3', DATABASE_TIMEOUT: '60' })).toEqual({
      pool: 3,
      statementSeconds: 60,
    });
  });

  it.each(['DATABASE_POOL', 'DATABASE_TIMEOUT'])('refuses %s=0', (name) => {
    expect(() => readDatabaseLimits({ [name]: '0' })).toThrow(name);
  });
});

describe('readDrainSeconds', () => {
  it('is 0 when unset, and takes a number of seconds', () => {
    expect(readDrainSeconds({})).toBe(0);
    expect(readDrainSeconds({ DRAIN_SECONDS: '5' })).toBe(5);
  });

  it.each(['-1', '61', '1.5', 'x'])('refuses %s', (value) => {
    expect(() => readDrainSeconds({ DRAIN_SECONDS: value })).toThrow('DRAIN_SECONDS');
  });
});

describe('readWebUrl', () => {
  it('is undefined when unset, and otherwise an http address', () => {
    expect(readWebUrl({})).toBeUndefined();
    expect(readWebUrl({ WEB_URL: 'http://127.0.0.1:3001' })).toBe('http://127.0.0.1:3001');
  });

  it.each(['https://a.test', 'http://a.test/', 'http://a.test/x', 'http://u:p@a.test', 'a.test'])(
    'refuses %s',
    (value) => {
      expect(() => readWebUrl({ WEB_URL: value })).toThrow('WEB_URL');
    },
  );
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

describe('TRUSTED_PROXIES', () => {
  it('is empty when unset, and otherwise a list of addresses and ranges', () => {
    expect(readTrustedProxies({})).toEqual([]);
    expect(readTrustedProxies({ TRUSTED_PROXIES: 'loopback,10.0.0.0/8,::1' })).toEqual([
      'loopback',
      '10.0.0.0/8',
      '::1',
    ]);
  });

  it.each(['true', '1', '*', 'proxy.test', '10.0.0.0/33', '10.0.0.0/8/8', ' ::1'])(
    'refuses %s',
    (value) => {
      expect(() => readTrustedProxies({ TRUSTED_PROXIES: value })).toThrow('TRUSTED_PROXIES');
    },
  );
});

describe('CORS_ORIGINS', () => {
  it('is empty when unset, and otherwise a list of origins', () => {
    expect(readCorsOrigins({})).toEqual([]);
    expect(readCorsOrigins({ CORS_ORIGINS: 'http://a.test:3002,https://b.test' })).toEqual([
      'http://a.test:3002',
      'https://b.test',
    ]);
  });

  it.each(['*', 'http://a.test/', 'http://a.test/path', 'ftp://a.test', 'a.test'])(
    'refuses %s',
    (value) => {
      expect(() => readCorsOrigins({ CORS_ORIGINS: value })).toThrow('CORS_ORIGINS');
    },
  );
});
