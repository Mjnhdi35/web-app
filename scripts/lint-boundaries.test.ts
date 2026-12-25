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
  ])('are refused in core: %j', async (code) => {
    await expect(rulesBroken('packages/core/src/index.ts', code)).resolves.toContain(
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
