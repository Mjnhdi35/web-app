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
});
