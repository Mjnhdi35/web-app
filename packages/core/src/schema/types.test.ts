import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSchema } from './types.ts';

const source = readFileSync(new URL('../../bootstrap.json', import.meta.url), 'utf8');

type Records = Record<string, Record<string, unknown>[]>;

/** The real bootstrap records after one edit. */
function changed(edit: (records: Records) => void): unknown {
  const records: unknown = JSON.parse(source);
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the test edits our own file
  edit(records as Records);
  return records;
}

/** Changes the first record of a table that matches. */
function set(table: string, match: Record<string, unknown>, values: Record<string, unknown>) {
  return changed((records) => {
    const record = records[table]?.find((candidate) =>
      Object.entries(match).every(([key, value]) => candidate[key] === value),
    );
    if (record === undefined) throw new Error(`no record in ${table}`);
    Object.assign(record, values);
  });
}

describe('parseSchema', () => {
  const tables = parseSchema(JSON.parse(source));
  const columnsOf = (name: string) =>
    tables.find((table) => table.name === name)?.columns.map((column) => column.name);

  it('describes every system table and column of ADR 0008', () => {
    expect(Object.fromEntries(tables.map((table) => [table.name, columnsOf(table.name)]))).toEqual({
      sys_tables: ['id', 'name', 'description'],
      sys_columns: [
        'id',
        'table_id',
        'name',
        'position',
        'type',
        'length',
        'precision',
        'scale',
        'nullable',
        'default_value',
        'generation',
        'description',
      ],
      sys_constraints: [
        'id',
        'table_id',
        'name',
        'kind',
        'referenced_table_id',
        'on_delete',
        'condition',
      ],
      sys_constraint_columns: [
        'id',
        'constraint_id',
        'column_id',
        'referenced_column_id',
        'position',
      ],
      sys_relations: [
        'id',
        'table_id',
        'name',
        'constraint_id',
        'direction',
        'through_constraint_id',
      ],
      sys_indexes: ['id', 'table_id', 'name', 'is_unique'],
      sys_index_columns: ['id', 'index_id', 'column_id', 'position', 'descending'],
      sys_schema_state: ['id', 'table_id', 'version'],
      sys_schema_changes: [
        'id',
        'base_version',
        'status',
        'plan',
        'destructive',
        'actor_id',
        'created_at',
        'finished_at',
      ],
      sys_schema_change_steps: ['id', 'change_id', 'position', 'operation', 'status', 'error'],
      sys_users: ['id', 'email', 'password_hash', 'disabled', 'failed_sign_ins', 'locked_until'],
      sys_sessions: ['id', 'user_id', 'token_digest', 'expires_at'],
      sys_tokens: ['id', 'user_id', 'name', 'token_digest', 'expires_at'],
      sys_roles: ['id', 'name', 'description'],
      sys_user_roles: ['id', 'user_id', 'role_id'],
      sys_permissions: ['id', 'role_id', 'table_id', 'action', 'filter', 'fields'],
    });
  });

  it('gives every system table a primary key on id', () => {
    for (const table of tables) {
      expect(table.constraints).toContainEqual(
        expect.objectContaining({ kind: 'primary_key', columns: ['id'] }),
      );
    }
  });

  it('resolves a foreign key to names', () => {
    expect(tables[1]?.constraints).toContainEqual({
      kind: 'foreign_key',
      name: 'sys_columns_table_id_fkey',
      columns: ['table_id'],
      references: { table: 'sys_tables', columns: ['id'] },
      onDelete: 'cascade',
    });
  });

  it.each([
    ['an unknown key', set('sys_tables', { id: 2 }, { colour: 'red' }), 'unknown key'],
    ['a value of the wrong type', set('sys_columns', { id: 1 }, { nullable: 'no' }), 'nullable'],
    ['a missing value', set('sys_columns', { id: 1 }, { position: null }), 'position'],
    ['a string over its length', set('sys_tables', { id: 1 }, { name: 'a'.repeat(64) }), 'name'],
    ['an unsafe name', set('sys_columns', { id: 2 }, { name: 'a b' }), 'name'],
    ['an unknown column type', set('sys_columns', { id: 3 }, { type: 'money' }), 'type'],
    ['a failed check', set('sys_constraints', { id: 1 }, { kind: 'magic' }), 'kind'],
    [
      'a foreign key without a target',
      set('sys_constraints', { kind: 'foreign_key' }, { referenced_table_id: null }),
      'target',
    ],
    ['a duplicate value', set('sys_tables', { id: 2 }, { name: 'sys_tables' }), 'duplicate'],
    ['a missing reference', set('sys_columns', { id: 1 }, { table_id: 99 }), 'missing'],
  ])('refuses %s', (_case, records, message) => {
    expect(() => parseSchema(records)).toThrow(message);
  });
});
