import type { Table } from '@web-app/sdk';
import { describe, expect, it } from 'vitest';
import { conflictFields, tableFields } from './table-form.ts';

const book: Table = {
  name: 'book',
  columns: [
    {
      name: 'shelf_id',
      type: 'integer',
      length: null,
      precision: null,
      scale: null,
      is_nullable: true,
      default: null,
      identity: false,
      is_unique: false,
    },
  ],
  relations: [{ kind: 'many_to_one', name: 'shelf', target: 'shelf', column: 'shelf_id' }],
};
const options = [{ value: '2', label: 'History' }];

describe('the input of a relation field', () => {
  it('is a list of names when every record is known', () => {
    const [field] = tableFields(book, { references: { shelf_id: { options, complete: true } } });
    expect(field).toMatchObject({ control: 'select', options });
    expect(field?.read?.('2')).toEqual({ ok: true, value: 2 });
  });

  it('is searched when the list is cut short, and a typed id when there is none', () => {
    const [cut] = tableFields(book, { references: { shelf_id: { options, complete: false } } });
    const [none] = tableFields(book);
    expect([cut?.control, none?.control]).toEqual(['picker', 'number']);
  });

  it('is typed as text when the target is identified by UUIDs', () => {
    const columns = book.columns.map((column) => ({ ...column, type: 'uuid' as const }));
    const [field] = tableFields({ ...book, columns });
    expect(field?.control).toBe('text');
  });
});

describe('a field someone else changed', () => {
  it('says what it holds now', () => {
    const changed = [{ path: 'shelf_id' }];
    expect(conflictFields(book, { shelf_id: 7 }, changed)).toEqual([
      { path: 'shelf_id', message: 'is now: 7' },
    ]);
    expect(conflictFields(book, { shelf_id: null }, changed)).toEqual([
      { path: 'shelf_id', message: 'is empty now' },
    ]);
  });
});
