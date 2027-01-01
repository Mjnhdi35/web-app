import type { Table } from '@web-app/sdk';
import { describe, expect, it } from 'vitest';
import { referenceOptions } from './references.ts';

const category: Table = { name: 'category', columns: [], relations: [] };

describe('the names of referenced records', () => {
  it('come from the display column, with the id where a name is shared or missing', () => {
    const records = [
      { id: 1, title: 'Tools' },
      { id: 2, title: 'Tea' },
      { id: 3, title: 'Tea' },
      { id: 4, title: null },
    ];
    const options = referenceOptions({ ...category, displayColumn: 'title' }, records);
    expect(options.map((option) => option.label)).toEqual([
      'Tools',
      'Tea (2)',
      'Tea (3)',
      'category 4',
    ]);
    expect(options.map((option) => option.value)).toEqual(['1', '2', '3', '4']);
  });

  it('are the label of the table and the id without a display column', () => {
    expect(referenceOptions({ ...category, label: 'Category' }, [{ id: 5 }])).toEqual([
      { value: '5', label: 'Category 5' },
    ]);
  });
});
