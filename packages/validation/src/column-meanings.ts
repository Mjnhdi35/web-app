/**
 * What a column means to people (ADR 0029). The type and rules follow from it. Entries are only
 * added: removing or changing one would touch columns that are stored.
 */
import type { ColumnType, Format, Widget } from './field-values.ts';

export const meanings = [
  'short_text',
  'long_text',
  'whole_number',
  'number',
  'money',
  'percent',
  'yes_no',
  'choice',
  'date',
  'date_time',
  'time',
  'email',
  'phone',
  'link',
  'slug',
  'color',
  'structured',
] as const;
export type Meaning = (typeof meanings)[number];

export interface ColumnMeaning {
  readonly type: ColumnType;
  /** These belong to the meaning; a column may not differ. */
  readonly fixed: { readonly format?: Format; readonly widget?: Widget };
  /** Filled in by a form, and free to change. */
  readonly suggested: {
    readonly length?: number;
    readonly precision?: number;
    readonly scale?: number;
  };
  /** What a form asks besides label, name, required and unique. */
  readonly asks: readonly ('length' | 'scale' | 'min' | 'max' | 'choices' | 'default')[];
}

const text = (length: number, format?: Format): ColumnMeaning => ({
  type: 'string',
  fixed: format === undefined ? {} : { format },
  suggested: { length },
  asks: ['default'],
});
const moment = (type: 'date' | 'datetime' | 'time'): ColumnMeaning => ({
  type,
  fixed: {},
  suggested: {},
  asks: ['default'],
});
const bounded = ['min', 'max', 'default'] as const;

export const columnMeanings: Readonly<Record<Meaning, ColumnMeaning>> = {
  short_text: { ...text(255), fixed: { widget: 'text' }, asks: ['length', 'default'] },
  long_text: { type: 'text', fixed: { widget: 'textarea' }, suggested: {}, asks: ['default'] },
  whole_number: { type: 'integer', fixed: {}, suggested: {}, asks: bounded },
  number: { type: 'decimal', fixed: {}, suggested: {}, asks: bounded },
  money: {
    type: 'decimal',
    fixed: {},
    suggested: { precision: 19, scale: 2 },
    asks: ['scale', ...bounded],
  },
  percent: { type: 'decimal', fixed: {}, suggested: { precision: 7, scale: 2 }, asks: bounded },
  yes_no: { type: 'boolean', fixed: {}, suggested: {}, asks: ['default'] },
  choice: { ...text(255), asks: ['choices', 'default'] },
  date: moment('date'),
  date_time: moment('datetime'),
  time: moment('time'),
  email: text(254, 'email'),
  phone: text(32, 'phone'),
  link: text(2048, 'url'),
  slug: text(255, 'slug'),
  color: text(7, 'color'),
  structured: { type: 'json', fixed: {}, suggested: {}, asks: [] },
};

/** Why a column is not what its meaning says. */
export function meaningProblem(column: {
  readonly meaning?: Meaning | undefined;
  readonly type: ColumnType;
  readonly format?: Format | undefined;
  readonly widget?: Widget | undefined;
  readonly choices?: readonly string[] | undefined;
}): string | undefined {
  if (column.meaning === undefined) return undefined;
  const { type, fixed } = columnMeanings[column.meaning];
  if (column.type !== type) return `${column.meaning} needs the type ${type}`;
  if (column.format !== fixed.format) {
    return `${column.meaning} needs ${fixed.format === undefined ? 'no format' : `the format ${fixed.format}`}`;
  }
  if (column.widget !== fixed.widget) {
    return `${column.meaning} needs ${fixed.widget === undefined ? 'no widget' : `the widget ${fixed.widget}`}`;
  }
  if ((column.meaning === 'choice') !== (column.choices !== undefined)) {
    return column.meaning === 'choice' ? 'choice needs choices' : 'only choice has choices';
  }
  return undefined;
}
