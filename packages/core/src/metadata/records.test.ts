import { check, systemRecords, sysUser, z } from '@web-app/validation';
import { describe, expect, it } from 'vitest';
import type { ColumnModel, TableModel } from '../model/definition.ts';
import { readSystemModel } from './system-model.ts';

const model = await readSystemModel();
const schemas: Readonly<Record<string, z.ZodObject>> = systemRecords;

const jsonTypes: Readonly<Partial<Record<ColumnModel['type'], string>>> = {
  integer: 'integer',
  string: 'string',
  text: 'string',
  boolean: 'boolean',
  datetime: 'string',
};

const types = z.union([z.string(), z.array(z.string())]).optional();
const option = z.object({ type: types, format: z.string().optional() });
const described = option.extend({ anyOf: z.array(option).optional() });

/** What the key takes: its JSON type, whether it is a time, and whether it may be null. */
function shapeOf(schema: z.core.$ZodType) {
  const own = described.parse(z.toJSONSchema(schema));
  // A nullable scalar is written as two options, or as one with two types.
  const options = (own.anyOf ?? [own]).flatMap(({ type, format }) =>
    [type].flat().map((one) => ({ type: one, format })),
  );
  const value = options.find((one) => one.type !== 'null');
  return {
    type: value?.type,
    time: value?.format === 'date-time',
    nullable: options.some((one) => one.type === 'null'),
  };
}

/** How the key and the column differ; `undefined` when they say the same. */
function difference(schema: z.core.$ZodType, column: ColumnModel): string | undefined {
  const { type, time, nullable } = shapeOf(schema);
  if (column.type === 'json') {
    // A JSON column holds any value, so only a scalar would say less than it.
    const scalar = type === 'string' || type === 'integer' || type === 'boolean';
    return scalar ? `${column.name}: json column, ${type} key` : undefined;
  }
  if (type !== jsonTypes[column.type]) return `${column.name}: type ${String(type)}`;
  if (time !== (column.type === 'datetime')) return `${column.name}: time`;
  return nullable === column.is_nullable ? undefined : `${column.name}: nullability`;
}

function differences(schema: z.ZodObject, table: TableModel): string[] {
  const shape: Readonly<Record<string, z.core.$ZodType>> = schema.shape;
  const keys = Object.keys(shape).toSorted();
  const names = table.columns.map((column) => column.name).toSorted();
  if (keys.join() !== names.join()) return [`keys ${keys.join()} against ${names.join()}`];
  return table.columns.flatMap((column) => {
    const key = shape[column.name];
    return key === undefined ? [] : (difference(key, column) ?? []);
  });
}

describe('the record schemas', () => {
  it('cover every system table', () => {
    expect(Object.keys(schemas).toSorted()).toEqual(model.map((table) => table.name).toSorted());
  });

  it.each(model)('of $name say what bootstrap.json says', (table) => {
    const schema = schemas[table.name];
    expect(schema && differences(schema, table)).toEqual([]);
  });

  it.each(model)('read every record of $name', (table) => {
    const schema = schemas[table.name];
    for (const row of table.rows) expect(schema && check(schema, row).ok).toBe(true);
  });

  it('fail on a key of another type or nullability', () => {
    const roles = model.find((table) => table.name === 'sys_roles');
    const wrong = systemRecords.sys_roles.extend({
      name: z.int(),
      is_administrator: z.boolean().nullish(),
    });
    expect(roles && differences(wrong, roles)).toEqual([
      'name: type integer',
      'is_administrator: nullability',
    ]);
  });

  it('keep the fields a developer added to a user', () => {
    const user = {
      id: 1,
      email: 'a@b.test',
      password_hash: 'x',
      is_disabled: false,
      failed_sign_ins: 0,
      nickname: 'ann',
    };
    expect(sysUser.parse(user)).toMatchObject({ nickname: 'ann' });
  });
});
