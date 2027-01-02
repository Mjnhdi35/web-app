import { check, z } from '@web-app/validation';

/** The id a path segment or a cell stands for: a number or a UUID, as its table was described. */
export function recordIdOf(text: string): string | number | undefined {
  if (/^[1-9]\d{0,14}$/.test(text)) return Number(text);
  return check(z.uuid(), text).ok ? text : undefined;
}
