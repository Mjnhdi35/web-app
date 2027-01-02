import type { Table } from '@web-app/sdk';
import { describe, expect, it } from 'vitest';
import { relationChange, relationFields, relationInput } from './new-relation.ts';

const table = (name: string, label: string, fields: string[] = []): Table => ({
  name,
  label,
  columns: fields.map((field) => ({
    name: field,
    type: 'integer',
    length: null,
    precision: null,
    scale: null,
    is_nullable: true,
    is_unique: false,
    default: null,
    identity: false,
  })),
  relations: [],
});
const book = table('book', 'Sách', ['id', 'ke_id']);
const shelf = table('shelf', 'Kệ', ['id']);

describe('a new relation', () => {
  it('proposes names that neither table has', () => {
    const starts = Object.fromEntries(
      relationFields('one', book, shelf).map(({ name, start }) => [name, start]),
    );
    expect(starts).toMatchObject({ label: 'Kệ', name: 'ke_2', otherName: 'book' });
    const own = relationFields('both', shelf, shelf).find(({ name }) => name === 'otherName');
    expect(own?.start).toBe('other_shelf');
  });

  it('puts the field in the table that holds it', () => {
    const values = { label: 'Kệ', name: 'ke', otherName: 'sach', onDelete: 'cascade' };
    expect(relationChange('one', book, shelf, values)).toMatchObject({
      table: 'book',
      name: 'ke',
      target: 'shelf',
      reverseName: 'sach',
      is_nullable: true,
    });
    expect(relationChange('many', book, shelf, values)).toMatchObject({
      table: 'shelf',
      name: 'sach',
      target: 'book',
      reverseName: 'ke',
    });
  });

  it.each([
    ['one', '0.name', 'name'],
    ['one', '0.reverseName', 'otherName'],
    ['many', '0.column.name', 'otherName'],
    ['many', '0.reverseName', 'name'],
    ['one', '0.onDelete', 'onDelete'],
  ] as const)('of %s marks the input of %s', (shape, path, input) => {
    expect(relationInput(shape, path)).toBe(input);
  });
});
