import { columnMeanings, fits, meaningProblem, meanings } from '@web-app/validation';
import { describe, expect, it } from 'vitest';
import { readForm } from '../../../packages/ui/src/lib/form-model.ts';
import { allKinds, columnOf, kindFields, textsOf } from './new-field.ts';

describe('a new field', () => {
  it('offers every meaning', () => {
    expect([...allKinds].sort()).toEqual([...meanings, 'other'].sort());
  });

  it.each(meanings)('makes a column of %s that is what it says', (meaning) => {
    const fields = kindFields(meaning);
    const starts = Object.fromEntries(fields.map(({ name, start = '' }) => [name, start]));
    const typed = { ...starts, label: 'X', name: 'x', choices: 'a\nb\na', required: 'true' };
    const read = readForm(fields, typed);
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    const column = columnOf(meaning, read.values);
    expect(column).toMatchObject({ meaning, name: 'x', label: 'X', is_nullable: false });
    const { type, fixed } = columnMeanings[meaning];
    const choices = meaning === 'choice' ? ['a', 'b'] : undefined;
    expect(column['choices']).toEqual(choices);
    expect(meaningProblem({ meaning, type, ...fixed, choices })).toBeUndefined();
    // Taken back into the form, it makes the same column again.
    const again = readForm(fields, { ...starts, ...textsOf(column) });
    expect(again.ok && columnOf(meaning, again.values)).toEqual(column);
  });

  it.each([
    ['whole_number', '5', 5],
    ['money', '4.50', '4.50'],
    ['yes_no', 'true', true],
    ['date', '2027-01-02', '2027-01-02'],
  ] as const)('reads the first value of %s as the field would', (meaning, text, value) => {
    const given = kindFields(meaning).find(({ name }) => name === 'default');
    expect(given?.read?.(text)).toEqual({ ok: true, value });
    expect(fits({ type: columnMeanings[meaning].type, length: null }, value)).toBe(true);
  });
});
