import type { ColumnModel } from './schema.ts';

export function sameType(a: ColumnModel, b: ColumnModel): boolean {
  return (
    a.type === b.type && a.length === b.length && a.precision === b.precision && a.scale === b.scale
  );
}

/** Whether every stored value can stay as it is, so the database need not rewrite the table. */
export function keepsStorage(from: ColumnModel, to: ColumnModel): boolean {
  if (sameType(from, to)) return true;
  if (from.type === 'string' && to.type === 'text') return true;
  if (from.type === 'string' && to.type === 'string') {
    return from.length !== null && to.length !== null && to.length >= from.length;
  }
  if (from.type === 'decimal' && to.type === 'decimal') {
    return (
      to.precision === null ||
      (from.precision !== null && to.precision >= from.precision && to.scale === from.scale)
    );
  }
  return false;
}
