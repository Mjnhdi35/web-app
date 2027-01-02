import { describe, expect, it } from 'vitest';
import { suggestName } from './suggest-name.ts';

describe('suggestName', () => {
  it.each([
    ['Khách hàng', 'khach_hang'],
    ['Đơn đặt hàng 2026', 'don_dat_hang_2026'],
    ['  Café & Co. ', 'cafe_co'],
    ['顧客', ''],
    ['2026 sales', ''],
  ])('makes a name of %s', (label, name) => {
    expect(suggestName(label)).toBe(name);
  });

  it('fits the length of a name', () => {
    expect(suggestName(`${'a'.repeat(62)} b`)).toBe('a'.repeat(62));
  });
});
