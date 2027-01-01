import { z } from '@web-app/validation';

/** In an address `after=` asks for the first page, which a body says with null. */
export const afterText = z
  .string()
  .transform((text) => (text === '' ? null : text))
  .optional();
