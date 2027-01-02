import { describe, expect, it } from 'vitest';
import { readDatabaseLimits } from './database-settings.ts';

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
