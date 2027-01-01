import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// A library only its one package may import.
const owned = {
  database: ['knex', 'knex/*', 'pg', 'pg/*'],
  zod: ['zod', 'zod/*'],
};

// What a frontend must not pull in: it reaches the data through the API only.
const serverOnly = ['@web-app/core', '@web-app/core/*', '@web-app/adapter-*'];

// Files with a function above the limits when these were set (design 0017). Take a file out once
// it is split; never add one.
const oversized = [
  '**/index.js',
  '**/src/openapi.ts',
  '**/src/routes/data.ts',
  '**/src/routes/public.ts',
  '**/components/endpoint.tsx',
  '**/components/records.tsx',
  '**/lib/fields.ts',
  '**/lib/forward.ts',
  '**/src/records/records.ts',
  '**/src/schema/create-tables.ts',
  '**/src/schema/operations.ts',
  '**/src/endpoints/endpoint.ts',
  '**/src/metadata/build-table.ts',
  '**/src/model/filter.ts',
  '**/src/model/record-problems.ts',
  '**/src/records/query.ts',
  '**/src/records/write.ts',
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

/**
 * Shared lint rules. Each package passes its own directory, so type-aware rules read its tsconfig.
 *
 * @param {string} tsconfigRootDir
 * @param {{ owns?: keyof typeof owned; frontend?: boolean }} [options]
 */
export function createConfig(tsconfigRootDir, { owns, frontend = false } = {}) {
  const refused = Object.entries(owned).flatMap(([name, list]) => (name === owns ? [] : list));
  if (frontend) refused.push(...serverOnly);
  const unchecked =
    owns === 'zod'
      ? []
      : [
          {
            selector: 'CallExpression[callee.property.name=/^safeParse(Async)?$/]',
            message: 'Use check or parse from @web-app/validation.',
          },
        ];
  return defineConfig(
    globalIgnores([
      '**/dist/**',
      '**/.next/**',
      '**/next-env.d.ts',
      'coverage/**',
      '**/.scratch/**',
    ]),
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        // An assertion needs an eslint-disable comment that states why.
        '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        'no-restricted-imports': ['error', { patterns: refused }],
        'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'xxx'], location: 'anywhere' }],
        'no-restricted-syntax': [
          'error',
          ...unchecked,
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
        ],
      },
    },
    {
      ignores: ['**/*.test.ts', '**/*.test.tsx', ...oversized],
      rules: limits,
    },
    // A component is mostly markup.
    { files: ['**/*.tsx'], ignores: oversized, rules: componentLimits },
    prettier,
  );
}
