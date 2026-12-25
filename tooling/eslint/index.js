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
    globalIgnores(['**/dist/**', 'coverage/**']),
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
      },
    },
    prettier,
  );
}
