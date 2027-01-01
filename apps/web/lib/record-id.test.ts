import { describe, expect, it } from 'vitest';
import { recordIdOf } from './record-id.ts';

describe('the id in an address', () => {
  it('is a number or a UUID', () => {
    const uuid = '01890a5d-ac96-774b-bcce-b302099a8057';
    expect(recordIdOf('12')).toBe(12);
    expect(recordIdOf(uuid)).toBe(uuid);
  });

  it.each(['', '0', '-1', '1.5', 'x', '01890a5d'])('is not "%s"', (text) => {
    expect(recordIdOf(text)).toBeUndefined();
  });
});
