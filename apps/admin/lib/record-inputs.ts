// Between what a form holds and what the API stores; `@web-app/fields` checks the values.
import {
  displayText,
  editableFields,
  inputKind,
  readRecord,
  type Input,
  type ReadRecord,
} from '@web-app/fields';
import type { Field, Table } from '@web-app/sdk';

export type Inputs = Record<string, string>;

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

export function initialInputs(table: Table, record?: Readonly<Record<string, unknown>>): Inputs {
  return Object.fromEntries(
    editableFields(table).map((field) => [
      field.name,
      record === undefined ? '' : textOf(field, table, record[field.name]),
    ]),
  );
}

function inputOf(field: Field, table: Table, text: string): Input {
  if (text === '') return field.nullable ? null : '';
  if (field.type === 'boolean') return text === 'true';
  if (inputKind(field, table) !== 'datetime') return text;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toISOString();
}

/**
 * The values to send. A new record leaves out what was not filled, so the database gives
 * its default; a change sends only what differs from `before`.
 */
export function valuesToSend(table: Table, inputs: Inputs, before?: Inputs): ReadRecord {
  const given = Object.fromEntries(
    editableFields(table)
      .filter(({ name }) =>
        before === undefined ? inputs[name] !== '' : inputs[name] !== before[name],
      )
      .map((field) => [field.name, inputOf(field, table, inputs[field.name] ?? '')]),
  );
  return readRecord(table, given, { partial: before !== undefined });
}
