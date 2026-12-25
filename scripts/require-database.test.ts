import { describe, expect, it } from 'vitest';
import { requireDatabase } from './require-database.ts';

describe('requireDatabase', () => {
  it('refuses a CI run without DATABASE_URL', () => {
    expect(() => {
      requireDatabase({ CI: 'true' });
    }).toThrow('DATABASE_URL');
  });

  it('accepts a CI run with DATABASE_URL', () => {
    expect(() => {
      requireDatabase({ CI: 'true', DATABASE_URL: 'postgres://localhost/app' });
    }).not.toThrow();
  });

  it('lets a local run skip the database tests', () => {
    expect(() => {
      requireDatabase({});
    }).not.toThrow();
  });
});
