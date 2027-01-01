import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// A library only its one package may import.
const database = ['knex', 'knex/*', 'pg', 'pg/*'];
const zod = ['zod', 'zod/*'];
// All a frontend may use of ours: it reaches the data through the API only.
const serverOnly = ['@web-app/*', '!@web-app/sdk', '!@web-app/ui', '!@web-app/validation'];

/** @returns {import('eslint').Linter.RulesRecord} */
const refuse = (/** @type {string[]} */ ...names) => ({
  'no-restricted-imports': ['error', { patterns: names }],
});

const refusedSyntax = [
  {
    selector:
      'MemberExpression[object.name=/^(it|test|describe)$/][property.name=/^(only|skip|todo)$/]',
    message: 'A focused or skipped test hides the others. Fix the test or ask the owner.',
  },
  {
    selector:
      'MemberExpression[object.object.name=/^(it|test|describe)$/][property.name=/^(only|skip|todo)$/]',
    message: 'A focused or skipped test hides the others. Fix the test or ask the owner.',
  },
  {
    // no-empty lets a comment through.
    selector: 'CatchClause > BlockStatement[body.length=0]',
    message: 'Handle the error or let it propagate.',
  },
  {
    selector:
      "CallExpression[callee.property.name='catch'] > :function > BlockStatement[body.length=0]",
    message: 'Handle the error or let it propagate.',
  },
];

// Files with a function above the limits when these were set (design 0017). Take a file out once
// it is split; never add one.
const oversized = [
  '**/src/openapi.ts',
  '**/src/routes/data.ts',
  '**/src/routes/public.ts',
  '**/components/endpoint.tsx',
  '**/lib/fields.ts',
  '**/lib/forward.ts',
  '**/src/records/records.ts',
  '**/src/schema/create-tables.ts',
  '**/src/schema/operations.ts',
  '**/src/endpoints/endpoint.ts',
  '**/src/model/record-problems.ts',
  '**/src/schema-change/requests.ts',
  '**/src/client.ts',
  '**/src/components/model-form.tsx',
];

/** @type {import('eslint').Linter.RulesRecord} */
const limits = {
  complexity: ['error', 15],
  'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
};
/** @type {import('eslint').Linter.RulesRecord} */
const componentLimits = {
  'max-lines-per-function': ['error', { max: 100, skipBlankLines: true, skipComments: true }],
};

export default defineConfig(
  globalIgnores(['**/dist/**', '**/.next/**', '**/next-env.d.ts', 'coverage/**', '**/.scratch/**']),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // An assertion needs an eslint-disable comment that states why.
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'xxx'], location: 'anywhere' }],
      ...refuse(...database, ...zod),
      'no-restricted-syntax': [
        'error',
        ...refusedSyntax,
        {
          selector: 'CallExpression[callee.property.name=/^safeParse(Async)?$/]',
          message: 'Use check or parse from @web-app/validation.',
        },
      ],
    },
  },
  {
    files: ['packages/validation/**'],
    rules: { ...refuse(...database), 'no-restricted-syntax': ['error', ...refusedSyntax] },
  },
  { files: ['packages/adapter-postgres/**'], rules: refuse(...zod) },
  {
    files: ['apps/web/**', 'packages/ui/**', 'packages/sdk/**'],
    rules: refuse(...database, ...zod, ...serverOnly),
  },
  {
    files: ['packages/adapter-postgres/src/migrate/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@web-app/*'],
              allowTypeImports: true,
              // It must keep doing what it did, so it may not run newer code.
              message: 'A migration imports only types.',
            },
          ],
        },
      ],
    },
  },
  { ignores: ['**/*.test.ts', '**/*.test.tsx', ...oversized], rules: limits },
  // A component is mostly markup.
  { files: ['**/*.tsx'], ignores: oversized, rules: componentLimits },
  prettier,
);
