/** Turns what a person fills in about a new field into the column that is asked for. */
import type { Field } from '@web-app/sdk';
import type { FormField, Texts, Values } from '@web-app/ui/lib/form-model';
import {
  columnMeanings,
  columnTypes,
  autoValues,
  suggestName,
  type ColumnMeaning,
  type ColumnType,
  type Meaning,
} from '@web-app/validation';
import { readInput, type Read } from './fields.ts';

/** `other` is a bare database type, for what no kind says. */
export type Kind = Meaning | 'other';

export const kindNames: Readonly<Record<Kind, string>> = {
  short_text: 'Short text',
  long_text: 'Long text',
  number: 'Number',
  money: 'Money',
  choice: 'Choice',
  date: 'Date',
  yes_no: 'Yes or no',
  link: 'Link',
  whole_number: 'Whole number',
  percent: 'Percent',
  date_time: 'Date and time',
  time: 'Time',
  email: 'Email',
  phone: 'Phone',
  slug: 'Address part',
  color: 'Colour',
  structured: 'Structured data',
  other: 'Database type',
};

/** Shown before "All kinds" is asked for. */
export const commonKinds: readonly Kind[] = [
  'short_text',
  'long_text',
  'number',
  'money',
  'choice',
  'date',
  'yes_no',
  'link',
];
export const allKinds: readonly Kind[] = [
  ...commonKinds,
  'whole_number',
  'percent',
  'date_time',
  'time',
  'email',
  'phone',
  'slug',
  'color',
  'structured',
  'other',
];

const numberText = (text: string): Read =>
  text.trim() !== '' && Number.isFinite(Number(text))
    ? { ok: true, value: Number(text) }
    : { ok: false, message: 'must be a number' };

const choiceLines = (text: string): Read => {
  const values = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return values.length === 0
    ? { ok: false, message: 'give at least one' }
    : { ok: true, value: [...new Set(values)] };
};

/** The first value is read as the field itself would read it. */
function defaultOf(type: ColumnType, text: string): Read {
  const field: Field = {
    name: 'default',
    type,
    length: null,
    precision: null,
    scale: null,
    is_nullable: false,
    is_unique: false,
    default: null,
    identity: false,
  };
  if (type === 'boolean') return readInput(field, text === 'true');
  const moment = new Date(text);
  const whole = type === 'datetime' && !Number.isNaN(moment.getTime());
  return readInput(field, whole ? moment.toISOString() : text);
}

const controls: Partial<Record<ColumnType, FormField['control']>> = {
  boolean: 'boolean',
  date: 'date',
  datetime: 'datetime',
  time: 'time',
  integer: 'number',
  decimal: 'number',
};

function asked({ type, asks, suggested }: ColumnMeaning): FormField[] {
  const all: Record<ColumnMeaning['asks'][number], FormField> = {
    choices: {
      name: 'choices',
      label: 'Choices',
      control: 'textarea',
      required: true,
      help: 'One on each line.',
      read: choiceLines,
    },
    length: {
      name: 'length',
      label: 'Longest text',
      control: 'number',
      more: true,
      start: String(suggested.length ?? ''),
      read: numberText,
    },
    scale: {
      name: 'scale',
      label: 'Digits after the point',
      control: 'number',
      more: true,
      start: String(suggested.scale ?? ''),
      read: numberText,
    },
    min: { name: 'min', label: 'At least', control: 'number', more: true, read: numberText },
    max: { name: 'max', label: 'At most', control: 'number', more: true, read: numberText },
    default: {
      name: 'default',
      label: 'Value when nothing is given',
      control: controls[type] ?? 'text',
      more: true,
      help: 'Records that exist already get it too.',
      read: (text) => defaultOf(type, text),
    },
  };
  return asks.map((ask) => all[ask]);
}

const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

const bare: readonly FormField[] = [
  {
    name: 'type',
    label: 'Type',
    control: 'select',
    required: true,
    options: options(columnTypes),
  },
  {
    name: 'auto',
    label: 'Set by the server',
    control: 'select',
    more: true,
    options: options(autoValues),
    help: 'A datetime for _at, an integer for _by; may then always be empty.',
  },
];

/** What is asked about a field of this kind. */
export const kindFields = (kind: Kind): FormField[] => [
  { name: 'label', label: 'Name', control: 'text', required: true },
  ...(kind === 'other' ? bare : asked(columnMeanings[kind])),
  { name: 'required', label: 'Must be filled in', control: 'checkbox' },
  { name: 'is_unique', label: 'No two records alike', control: 'checkbox' },
  {
    name: 'name',
    label: 'Technical name',
    control: 'text',
    required: true,
    more: true,
    follows: { field: 'label', make: suggestName },
  },
  { name: 'description', label: 'Description', control: 'text', more: true },
];

/** The column as the API takes it, with everything the kind settles written out. */
export function columnOf(kind: Kind, { required, ...values }: Values): Values {
  const is_nullable = required !== true || values['auto'] !== undefined;
  if (kind === 'other') return { ...values, is_nullable };
  const { type, fixed, suggested } = columnMeanings[kind];
  return { meaning: kind, type, ...fixed, ...suggested, ...values, is_nullable };
}

/** What was typed for a column, to change it before it is saved. */
export const textsOf = ({ is_nullable, choices, ...column }: Values): Texts => ({
  ...Object.fromEntries(
    Object.entries(column).map(([name, value]) => [name, value === false ? '' : String(value)]),
  ),
  ...(Array.isArray(choices) ? { choices: choices.join('\n') } : {}),
  required: is_nullable === false ? 'true' : '',
});

/** Where a refusal of the column belongs in the form. */
export const inputOf = (path: string): string => (path === 'is_nullable' ? 'required' : path);
