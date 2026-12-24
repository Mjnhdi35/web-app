import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

describe('readConfig', () => {
  it('listens on port 3000 when PORT is unset', () => {
    expect(readConfig({})).toEqual({ port: 3000 });
  });

  it('takes the port from PORT', () => {
    expect(readConfig({ PORT: '8080' })).toEqual({ port: 8080 });
  });

  it.each(['', 'abc', '0', '65536', '80.5'])('rejects PORT=%j', (value) => {
    expect(() => readConfig({ PORT: value })).toThrow('PORT');
  });
});
