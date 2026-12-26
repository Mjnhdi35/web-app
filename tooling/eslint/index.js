import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * Shared lint rules. Each package passes its own directory, so type-aware rules read its tsconfig.
 *
 * @param {string} tsconfigRootDir
 */
export function createConfig(tsconfigRootDir) {
  return defineConfig(
    globalIgnores(['**/dist/**', 'coverage/**', '**/.scratch/**']),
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
        // Only a database adapter may import these; its own config turns the rule off.
        'no-restricted-imports': ['error', { patterns: ['knex', 'knex/*', 'pg', 'pg/*'] }],
        'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'xxx'], location: 'anywhere' }],
        'no-restricted-syntax': [
          'error',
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
    prettier,
  );
}
