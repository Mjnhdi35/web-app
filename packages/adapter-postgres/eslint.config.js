import { createConfig } from '@web-app/eslint-config';

// The one package that may talk to the database.
export default [
  ...createConfig(import.meta.dirname, { owns: 'database' }),
  {
    // A migration must keep doing what it did, so it may not run code of a newer core.
    files: ['src/migrate/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@web-app/core'],
              allowTypeImports: true,
              message: 'A migration imports only types of the core.',
            },
          ],
        },
      ],
    },
  },
];
