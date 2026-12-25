import { ValidationError } from '@web-app/core';

/** A record id from a path. */
export function idOf(value: string): number {
  if (!/^\d{1,15}$/.test(value)) throw new ValidationError([], 'the id is a number');
  return Number(value);
}
