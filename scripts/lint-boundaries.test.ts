import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/** Lints the text as if it were the content of an existing file. */
async function rulesBroken(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await new ESLint().lintText(code, { filePath });
  return result?.messages.map((message) => message.ruleId) ?? [];
}

// Type-aware linting loads a whole TypeScript project first.
describe('database imports', { timeout: 30_000 }, () => {
  it.each([
    "import knex from 'knex';\nexport const a = knex;\n",
    "import type { Knex } from 'knex';\nexport type A = Knex;\n",
    "import pg from 'pg';\nexport const a = pg;\n",
  ])('are refused in the model: %j', async (code) => {
    await expect(rulesBroken('packages/model/src/index.ts', code)).resolves.toContain(
      'no-restricted-imports',
    );
  });

  it('are refused in the API', async () => {
    const code = "import knex from 'knex';\nexport const a = knex;\n";
    await expect(rulesBroken('apps/api/src/main.ts', code)).resolves.toContain(
      'no-restricted-imports',
    );
  });

  it('are allowed in the PostgreSQL adapter', async () => {
    const code = "import knex from 'knex';\nexport const a = knex;\n";
    await expect(
      rulesBroken('packages/adapter-postgres/src/index.ts', code),
    ).resolves.not.toContain('no-restricted-imports');
  });
});

describe('imports of a migration', { timeout: 30_000 }, () => {
  const file = 'packages/adapter-postgres/src/migrate/migrate.ts';
  const rule = '@typescript-eslint/no-restricted-imports';

  it('may be types only', async () => {
    const code = "import { USERS } from '@web-app/metadata';\nexport const a = USERS;\n";
    await expect(rulesBroken(file, code)).resolves.toContain(rule);
    const types =
      "import type { TableModel } from '@web-app/model';\nexport type A = TableModel;\n";
    await expect(rulesBroken(file, types)).resolves.not.toContain(rule);
  });
});

describe('server imports in a frontend package', { timeout: 30_000 }, () => {
  it.each(['@web-app/records', '@web-app/adapter-postgres', 'knex'])('refuses %s', async (name) => {
    const code = `import * as server from '${name}';\nexport const a = server;\n`;
    await expect(rulesBroken('packages/sdk/src/index.ts', code)).resolves.toContain(
      'no-restricted-imports',
    );
  });
});

describe('tests and errors', { timeout: 30_000 }, () => {
  const file = 'packages/model/src/index.ts';

  it.each([
    "import { it } from 'vitest';\nit.only('a', () => 1);\n",
    "import { it } from 'vitest';\nit.skip('a', () => 1);\n",
    "import { describe } from 'vitest';\ndescribe.todo('a');\n",
    "import { it } from 'vitest';\nit.concurrent.only('a', () => 1);\n",
    'export function f(): void {\n  try {\n    JSON.parse("1");\n  } catch {\n    // ignored\n  }\n}\n',
    'export const p = Promise.resolve().catch(() => {\n  // ignored\n});\n',
  ])('are refused: %j', async (code) => {
    await expect(rulesBroken(file, code)).resolves.toContain('no-restricted-syntax');
  });

  it('allows a suite that depends on the environment', async () => {
    const code = "import { describe } from 'vitest';\ndescribe.skipIf(false)('a', () => 1);\n";
    await expect(rulesBroken(file, code)).resolves.not.toContain('no-restricted-syntax');
  });
});
