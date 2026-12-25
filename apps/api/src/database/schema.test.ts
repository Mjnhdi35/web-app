import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSchema } from './schema.ts';

const source = readFileSync(new URL('../../bootstrap.json', import.meta.url), 'utf8');

/** The real bootstrap file with one piece of text replaced. */
function changed(from: string, to: string): unknown {
  expect(source).toContain(from);
  return JSON.parse(source.replace(from, to));
}

describe('parseSchema', () => {
  it('builds the two system tables from the records that describe them', () => {
    const tables = parseSchema(JSON.parse(source));
    expect(tables.map((table) => [table.name, table.columns.map((column) => column.name)])).toEqual(
      [
        ['sys_tables', ['id', 'name', 'description']],
        ['sys_columns', ['id', 'table_id', 'name', 'type', 'nullable', 'references_table_id']],
      ],
    );
    expect(tables[1]?.columns[1]?.references).toBe('sys_tables');
  });

  it.each([
    [
      'a misspelt key',
      '"description": "Describes every column"',
      '"descripton": "x"',
      'unknown key',
    ],
    ['a value of the wrong type', '"nullable": true', '"nullable": "yes"', 'nullable'],
    ['an unknown column type', '"type": "text"', '"type": "money"', 'type'],
    ['a missing table', '"references_table_id": 1 },', '"references_table_id": 9 },', 'reference'],
    ['an unsafe name', '"name": "description", "type"', '"name": "a b", "type"', 'name'],
  ])('refuses %s', (_case, from, to, message) => {
    expect(() => parseSchema(changed(from, to))).toThrow(message);
  });
});
