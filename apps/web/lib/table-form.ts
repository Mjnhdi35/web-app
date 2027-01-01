/** A form made from the description of a table that the API gives. */
import type { Field, Table } from '@web-app/sdk';
import type { Control, FormField, Texts } from '@web-app/ui/lib/form-model';
import type { References } from './references';
import { displayText, editableFields, inputKind, readInput, type InputKind } from './fields.ts';

const controls: Readonly<Record<InputKind, Control>> = {
  text: 'text',
  email: 'email',
  url: 'url',
  tel: 'tel',
  select: 'select',
  time: 'time',
  textarea: 'textarea',
  number: 'number',
  switch: 'boolean',
  date: 'date',
  datetime: 'datetime',
  json: 'textarea',
  reference: 'number',
};

/** `datetime-local` speaks in the time of the browser, without an offset. */
function toLocal(value: string): string {
  const date = new Date(value);
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 23);
}

export function textOf(field: Field, table: Table, value: unknown): string {
  const text = displayText(field, value);
  return inputKind(field, table) === 'datetime' && text !== '' ? toLocal(text) : text;
}

function read(field: Field, table: Table, text: string) {
  if (text === '') return readInput(field, field.is_nullable ? null : '');
  if (field.type === 'boolean') return readInput(field, text === 'true');
  if (inputKind(field, table) !== 'datetime') return readInput(field, text);
  const date = new Date(text);
  return readInput(field, Number.isNaN(date.getTime()) ? text : date.toISOString());
}

/**
 * `creating` marks what a new record cannot do without. A relation field is picked by name
 * when every record it can point at is known, and typed as an id when not.
 */
export function tableFields(
  table: Table,
  {
    creating = false,
    references = {},
  }: { readonly creating?: boolean; readonly references?: References } = {},
): FormField[] {
  return editableFields(table).map((field) => {
    const reference = references[field.name];
    const picked = reference?.complete === true ? reference.options : undefined;
    const options = picked ?? field.choices?.map((value) => ({ value, label: value }));
    const kind = inputKind(field, table);
    const typed = kind === 'reference' && field.type === 'uuid' ? 'text' : controls[kind];
    return {
      name: field.name,
      control: picked === undefined ? typed : 'select',
      ...(field.label === undefined ? {} : { label: field.label }),
      ...(options === undefined ? {} : { options }),
      required: creating && !field.is_nullable && field.default === null,
      ...(field.description === undefined ? {} : { help: field.description }),
      read: (text) => read(field, table, text),
    };
  });
}

export const tableTexts = (table: Table, record: Readonly<Record<string, unknown>>): Texts =>
  Object.fromEntries(
    editableFields(table).map((field) => [field.name, textOf(field, table, record[field.name])]),
  );

/** What to say on each field that someone else changed: what it holds now. */
export const conflictFields = (
  table: Table,
  latest: Readonly<Record<string, unknown>>,
  changed: readonly { readonly path: string }[],
) =>
  changed.map(({ path }) => {
    const field = table.columns.find((column) => column.name === path);
    const text = field === undefined ? '' : textOf(field, table, latest[path]);
    return { path, message: text === '' ? 'is empty now' : `is now: ${text}` };
  });
