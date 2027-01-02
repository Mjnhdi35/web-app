import { describe, expect, it } from 'vitest';
import { toAdapterError } from './errors.ts';

describe('driver errors', () => {
  const driver = (code: string) => Object.assign(new Error('statement'), { code });

  it('calls the database unreachable only when the connection failed', () => {
    for (const code of ['ECONNREFUSED', '08000', '08001', '08006']) {
      expect(toAdapterError(driver(code))).toMatchObject({ kind: 'unavailable' });
    }
    expect(toAdapterError(driver('08P01'))).toMatchObject({ kind: 'other' });
  });

  it.each([
    ['40P01', 'collision'],
    ['57014', 'timeout'],
    ['57P01', 'unavailable'],
    ['53300', 'unavailable'],
    ['ECONNRESET', 'unavailable'],
  ])('reads %s as %s', (code, kind) => {
    expect(toAdapterError(driver(code))).toMatchObject({ kind });
  });

  it('knows a lost connection, which has no code, from an error of our own', () => {
    const lost = new Error('Connection terminated unexpectedly');
    expect(toAdapterError(lost)).toMatchObject({ kind: 'unavailable' });
    const own = new Error('a bug');
    expect(toAdapterError(own)).toBe(own);
  });
});
