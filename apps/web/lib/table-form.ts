/** A form made from the description of a table that the API gives. */
import type { Field, Table } from '@web-app/sdk';
import {
  listIn,
  listText,
  type Control,
  type FormField,
  type Texts,
} from '@web-app/ui/lib/form-model';
import { recordIdOf } from './record-id.ts';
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
 * `creating` marks what a new record cannot do without. A relation field is picked from a list
 * when every record it can point at is known, searched when not, and typed as an id when the
 * target cannot be read.
 */
export function tableFields(
  table: Table,
  {
    creating = false,
    references = {},
  }: { readonly creating?: boolean; readonly references?: References } = {},
): FormField[] {
  const own = editableFields(table).map((field): FormField => {
    const reference = references[field.name];
    const options = reference?.options ?? field.choices?.map((value) => ({ value, label: value }));
    const kind = inputKind(field, table);
    const typed = kind === 'reference' && field.type === 'uuid' ? 'text' : controls[kind];
    return {
      name: field.name,
      control: reference === undefined ? typed : reference.complete ? 'select' : 'picker',
      ...(reference?.search === undefined ? {} : { search: reference.search }),
      ...(field.label === undefined ? {} : { label: field.label }),
      ...(options === undefined ? {} : { options }),
      required: creating && !field.is_nullable && field.default === null,
      ...(field.description === undefined ? {} : { help: field.description }),
      read: (text) => read(field, table, text),
    };
  });
  return [...own, ...linkFields(table, references)];
}

/** The relations to many, which are sent as what to add and what to remove. */
function linkFields(table: Table, references: References): FormField[] {
  return table.relations.flatMap(({ kind, name }) => {
    const reference = references[name];
    if (kind !== 'many_to_many' || reference?.many !== true) return [];
    const before = reference.options.map(({ value }) => value);
    const ids = (values: readonly string[]) => values.map((value) => recordIdOf(value) ?? value);
    return [
      {
        name,
        control: 'picker',
        many: true,
        label: reference.label ?? name,
        options: reference.options,
        ...(reference.search === undefined ? {} : { search: reference.search }),
        read: (text) => {
          const now = listIn(text);
          const add = ids(now.filter((value) => !before.includes(value)));
          const remove = ids(before.filter((value) => !now.includes(value)));
          return { ok: true, value: { add, remove } };
        },
      } satisfies FormField,
    ];
  });
}

export const tableTexts = (
  table: Table,
  record: Readonly<Record<string, unknown>>,
  references: References = {},
): Texts => ({
  ...Object.fromEntries(
    editableFields(table).map((field) => [field.name, textOf(field, table, record[field.name])]),
  ),
  ...Object.fromEntries(
    linkFields(table, references).map(({ name, options = [] }) => [
      name,
      listText(options.map(({ value }) => value)),
    ]),
  ),
});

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
