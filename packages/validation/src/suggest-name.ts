/**
 * A technical name made from what a person calls something: `Khách hàng` gives `khach_hang`.
 * Empty when nothing usable is left, as for a label in Chinese; the person then types one.
 */
export function suggestName(label: string): string {
  const plain = label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 63)
    .replace(/^_|_$/g, '');
  return /^[a-z]/.test(plain) ? plain : '';
}
