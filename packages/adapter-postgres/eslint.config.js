import { createConfig } from '@web-app/eslint-config';

export default [
  ...createConfig(import.meta.dirname),
  // The one package that may talk to the database.
  { rules: { 'no-restricted-imports': 'off' } },
];
