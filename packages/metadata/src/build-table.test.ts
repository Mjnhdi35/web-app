import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSchema } from './build-table.ts';

const source = readFileSync(new URL('../bootstrap.json', import.meta.url), 'utf8');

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

  it('describes every system table and column', () => {
    expect(Object.fromEntries(tables.map((table) => [table.name, columnsOf(table.name)]))).toEqual({
      sys_tables: [
        'id',
        'name',
        'description',
        'version',
        'is_system',
        'created_at',
        'updated_at',
        'label',
        'display_field_id',
        'id_type',
      ],
      sys_fields: [
        'id',
        'table_id',
        'name',
        'position',
        'type',
        'is_nullable',
        'is_unique',
        'is_indexed',
        'is_system',
        'is_hidden',
        'description',
        'options',
      ],
      sys_relations: ['id', 'field_id', 'target_table_id', 'name', 'reverse_name', 'on_delete'],
      sys_many_to_many: ['id', 'source_relation_id', 'target_relation_id', 'name'],
      sys_indexes: ['id', 'table_id', 'is_unique'],
      sys_index_fields: ['id', 'index_id', 'field_id', 'position', 'descending'],
      sys_checks: ['id', 'table_id', 'condition'],
      sys_schema_changes: [
        'id',
        'actor_id',
        'base_change_id',
        'request',
        'status',
        'error',
        'created_at',
        'finished_at',
      ],
      sys_schema_change_steps: [
        'id',
        'change_id',
        'position',
        'operation',
        'cost',
        'loses_data',
        'status',
        'error',
      ],
      sys_roles: ['id', 'name', 'description', 'is_administrator', 'created_at', 'updated_at'],
      sys_users: [
        'id',
        'email',
        'password_hash',
        'is_disabled',
        'role_id',
        'created_at',
        'updated_at',
      ],
      sys_sessions: ['id', 'user_id', 'token_digest', 'expires_at'],
      sys_api_tokens: [
        'id',
        'user_id',
        'name',
        'token_digest',
        'expires_at',
        'created_at',
        'updated_at',
      ],
      sys_permissions: ['id', 'role_id', 'table_id', 'action', 'filter', 'all_fields'],
      sys_permission_fields: ['id', 'permission_id', 'field_id'],
      sys_endpoints: ['id', 'name', 'table_id', 'description', 'created_at', 'updated_at'],
      sys_endpoint_methods: ['id', 'endpoint_id', 'method', 'is_public', 'filter'],
      sys_endpoint_fields: ['id', 'endpoint_method_id', 'field_id'],
      sys_endpoint_roles: ['id', 'endpoint_method_id', 'role_id'],
      sys_sign_in_attempts: ['id', 'user_id', 'address', 'failures', 'until'],
      sys_write_keys: ['id', 'key_digest', 'request_digest', 'record_ids', 'created_at'],
      sys_jobs: [
        'id',
        'kind',
        'input',
        'state',
        'attempts',
        'due_at',
        'once_key',
        'last_error',
        'created_at',
        'ended_at',
      ],
      sys_meta: ['id', 'revision'],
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
    expect(tables[1]?.constraints).toContainEqual(
      expect.objectContaining({
        kind: 'foreign_key',
        columns: ['table_id'],
        references: { table: 'sys_tables', columns: ['id'] },
        onDelete: 'cascade',
      }),
    );
  });

  it('hides the columns that hold secrets', () => {
    const hidden = tables.flatMap((table) =>
      table.columns.filter((c) => c.is_hidden === true).map((c) => `${table.name}.${c.name}`),
    );
    expect(hidden).toEqual([
      'sys_users.password_hash',
      'sys_sessions.token_digest',
      'sys_api_tokens.token_digest',
      'sys_write_keys.key_digest',
      'sys_write_keys.request_digest',
    ]);
  });

  it.each([
    ['an unknown key', set('sys_tables', { id: 2 }, { colour: 'red' }), 'unknown key'],
    [
      'a value of the wrong type',
      set('sys_fields', { id: 1 }, { is_nullable: 'no' }),
      'is_nullable',
    ],
    ['a missing value', set('sys_fields', { id: 1 }, { position: null }), 'position'],
    ['a string over its length', set('sys_tables', { id: 1 }, { name: 'a'.repeat(64) }), 'name'],
    ['an unsafe name', set('sys_fields', { id: 1 }, { name: 'a b' }), 'name'],
    ['an unknown column type', set('sys_fields', { id: 2 }, { type: 'money' }), 'type'],
    [
      'an unknown delete rule',
      set('sys_relations', { id: 1 }, { on_delete: 'magic' }),
      'on_delete',
    ],
    [
      'a relation without a target',
      set('sys_relations', { id: 1 }, { target_table_id: 99 }),
      'missing',
    ],
    ['a duplicate value', set('sys_tables', { id: 2 }, { name: 'sys_tables' }), 'duplicate'],
    ['a missing reference', set('sys_relations', { id: 1 }, { field_id: 9999 }), 'missing'],
    ['an unknown option', set('sys_fields', { id: 1 }, { options: { step: 1 } }), 'step'],
  ])('refuses %s', (_case, records, message) => {
    expect(() => parseSchema(records)).toThrow(message);
  });
});
