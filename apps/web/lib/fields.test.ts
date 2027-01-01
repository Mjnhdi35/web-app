import type { Field, Table } from '@web-app/sdk';
import { describe, expect, it } from 'vitest';
import { displayText, editableFields, inputKind, readInput, readRecord } from './fields.ts';

const field = (type: Field['type'], extra: Partial<Field> = {}): Field => ({
  name: 'f',
  type,
  length: null,
  precision: null,
  scale: null,
  is_nullable: false,
  default: null,
  identity: false,
  is_unique: false,
  ...extra,
});

const table = (columns: Field[], relations: Table['relations'] = []): Table => ({
  name: 't',
  columns,
  relations,
});

describe('one value', () => {
  it.each([
    ['integer', '-2147483648', -2147483648],
    ['bigint', '9223372036854775807', '9223372036854775807'],
    ['decimal', '12345678901234567890.5', '12345678901234567890.5'],
    ['float', '1.5e3', 1500],
    ['string', '', ''],
    ['text', 'a\nb', 'a\nb'],
    ['date', '2026-12-29', '2026-12-29'],
    ['datetime', '2026-12-29T10:00:00+07:00', '2026-12-29T10:00:00+07:00'],
    ['uuid', '3f2504e0-4f89-41d3-9a0c-0305e82c3301', '3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
    ['json', '{"a":[1]}', { a: [1] }],
  ] as const)('reads %s %j', (type, input, value) => {
    expect(readInput(field(type), input)).toEqual({ ok: true, value });
  });

  it.each([
    ['integer', '2147483648'],
    ['integer', '1.5'],
    ['bigint', '9223372036854775808'],
    ['decimal', '1e3'],
    ['float', ' '],
    ['float', 'Infinity'],
    ['date', '2026-02-30'],
    ['date', '0000-01-01'],
    ['datetime', '2026-12-29T10:00'],
    ['uuid', 'x'],
    ['json', '{'],
    ['boolean', 'true'],
  ] as const)('refuses %s %j', (type, input) => {
    expect(readInput(field(type), input)).toEqual({
      ok: false,
      message: `must be of type ${type}`,
    });
  });

  it.each([null, ''])('takes %j as empty only where the field may be empty', (input) => {
    expect(readInput(field('integer'), input)).toEqual({ ok: false, message: 'may not be empty' });
    expect(readInput(field('integer', { is_nullable: true }), input)).toEqual({
      ok: true,
      value: null,
    });
  });

  it('refuses a number outside the bounds and a text past the length', () => {
    const bounds = field('decimal', { min: 1, max: 5 });
    expect(readInput(bounds, '0.5')).toEqual({ ok: false, message: 'must be at least 1' });
    expect(readInput(bounds, '6')).toEqual({ ok: false, message: 'must be at most 5' });
    expect(readInput(field('string', { length: 2 }), 'abc').ok).toBe(false);
  });
});

describe('a record', () => {
  const columns = [
    field('integer', { name: 'id', identity: true }),
    field('string', { name: 'name' }),
    field('integer', { name: 'stock', default: 0 }),
    field('string', { name: 'secret', is_hidden: true }),
    field('integer', { name: 'shop_id', is_nullable: true }),
  ];
  const product = table(columns, [
    { kind: 'many_to_one', name: 'shop', target: 'shop', column: 'shop_id' },
  ]);

  it('offers neither the id nor a hidden field', () => {
    expect(editableFields(product).map((f) => f.name)).toEqual(['name', 'stock', 'shop_id']);
  });

  it('requires only a new field with no default that may not be empty', () => {
    expect(readRecord(product, {})).toEqual({
      ok: false,
      problems: [{ path: 'name', message: 'is required' }],
    });
    expect(readRecord(product, {}, { partial: true })).toEqual({ ok: true, values: {} });
  });

  it('reads the given inputs and reports each refused one', () => {
    expect(readRecord(product, { name: 'a', shop_id: '4' })).toEqual({
      ok: true,
      values: { name: 'a', shop_id: 4 },
    });
    expect(readRecord(product, { name: null, stock: 'x' })).toEqual({
      ok: false,
      problems: [
        { path: 'name', message: 'may not be empty' },
        { path: 'stock', message: 'must be of type integer' },
      ],
    });
  });

  it('chooses the input from the type, and from the relation', () => {
    expect(columns.map((c) => inputKind(c, product))).toEqual([
      'number',
      'text',
      'number',
      'text',
      'reference',
    ]);
  });

  it('shows a stored value as text', () => {
    expect(displayText(field('json'), 'a')).toBe('"a"');
    expect(displayText(field('boolean'), false)).toBe('false');
    expect(displayText(field('string'), null)).toBe('');
  });
});

describe('the settings of a content field', () => {
  it('refuses a text outside the choices or the format', () => {
    const status = field('string', { choices: ['draft', 'live'] });
    expect(readInput(status, 'live')).toEqual({ ok: true, value: 'live' });
    expect(readInput(status, 'gone')).toEqual({ ok: false, message: 'must be one of draft, live' });
    expect(readInput(field('string', { format: 'slug' }), 'A b').ok).toBe(false);
    expect(readInput(field('string', { format: 'email' }), 'ann@example.test').ok).toBe(true);
    expect(readInput(field('time'), '25:00').ok).toBe(false);
  });

  it('offers no field the server sets, and picks the input', () => {
    const columns = [
      field('string', { name: 'status', choices: ['a'] }),
      field('time', { name: 'at' }),
      field('string', { name: 'body', widget: 'textarea' }),
      field('datetime', { name: 'created_at', auto: 'created_at', is_nullable: true }),
    ];
    const post = table(columns);
    expect(editableFields(post).map((f) => inputKind(f, post))).toEqual([
      'select',
      'time',
      'textarea',
    ]);
  });
});
