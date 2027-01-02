/**
 * Turns what a person types into the value of a field. The core stays the authority: a check
 * here only gives an early message.
 */
import type { Field, FieldProblem, Table } from '@web-app/sdk';
import { fits, ruleProblem } from '@web-app/validation';

export type InputKind =
  | 'text'
  | 'email'
  | 'url'
  | 'tel'
  | 'textarea'
  | 'number'
  | 'switch'
  | 'select'
  | 'date'
  | 'datetime'
  | 'time'
  | 'json'
  | 'reference';

/** What a form holds for one field; `null` is an emptied value. */
export type Input = string | boolean | null;

export type Read =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

/** Without the fields that only the server writes. */
export const editableFields = (table: Table): Field[] =>
  table.columns.filter(
    (field) => !field.identity && field.is_hidden !== true && field.auto === undefined,
  );

const byFormat: Readonly<Record<NonNullable<Field['format']>, InputKind>> = {
  email: 'email',
  url: 'url',
  phone: 'tel',
  slug: 'text',
  color: 'text',
};

export function inputKind(field: Field, table: Table): InputKind {
  const refers = table.relations.some((r) => r.kind === 'many_to_one' && r.column === field.name);
  if (refers) return 'reference';
  if (field.choices !== undefined) return 'select';
  if (field.format !== undefined) return byFormat[field.format];
  if (field.widget !== undefined) return field.widget;
  switch (field.type) {
    case 'integer':
    case 'bigint':
    case 'decimal':
    case 'float':
      return 'number';
    case 'boolean':
      return 'switch';
    case 'text':
      return 'textarea';
    case 'date':
      return 'date';
    case 'datetime':
      return 'datetime';
    case 'json':
      return 'json';
    case 'time':
      return 'time';
    case 'string':
    case 'uuid':
      return 'text';
  }
}

const refused = (message: string): Read => ({ ok: false, message });
const wrongType = (field: Field) => refused(`must be of type ${field.type}`);

/** The value the text stands for, or `undefined` when it stands for none of this type. */
function valueOf(field: Field, text: string): unknown {
  switch (field.type) {
    case 'integer':
      return /^-?\d+$/.test(text) ? Number(text) : undefined;
    case 'float':
      return text.trim() === '' ? undefined : Number(text);
    case 'boolean':
      return undefined;
    case 'json':
      try {
        const value: unknown = JSON.parse(text);
        return value;
      } catch {
        return undefined;
      }
    // `bigint` and `decimal` stay text, which loses no digit.
    case 'bigint':
    case 'decimal':
    case 'string':
    case 'text':
    case 'date':
    case 'datetime':
    case 'time':
    case 'uuid':
      return text;
  }
}

export function readInput(field: Field, input: Input): Read {
  if (input === null) {
    return field.is_nullable ? { ok: true, value: null } : refused('may not be empty');
  }
  if (typeof input === 'boolean') {
    return field.type === 'boolean' ? { ok: true, value: input } : wrongType(field);
  }
  // Empty text is a value of a text field, and no value of any other.
  if (input === '' && field.type !== 'string' && field.type !== 'text') {
    return readInput(field, null);
  }
  const value = valueOf(field, input);
  // The JSON text `null` means empty.
  if (value === null) return readInput(field, null);
  if (value === undefined) return wrongType(field);
  if (!fits(field, value)) {
    const long = field.type === 'string' && field.length !== null;
    return long
      ? refused(`must be of type string of at most ${String(field.length)} characters`)
      : wrongType(field);
  }
  const problem = ruleProblem(field, value);
  return problem === undefined ? { ok: true, value } : refused(problem);
}

export type ReadRecord =
  | { readonly ok: true; readonly values: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly problems: readonly FieldProblem[] };

/**
 * A field without an input is left out, so the database gives its default. `partial` is an
 * update, where nothing is required.
 */
export function readRecord(
  table: Table,
  inputs: Readonly<Record<string, Input | undefined>>,
  { partial = false } = {},
): ReadRecord {
  const values: Record<string, unknown> = {};
  const problems: FieldProblem[] = [];
  for (const field of editableFields(table)) {
    const input = inputs[field.name];
    if (input === undefined) {
      if (!partial && !field.is_nullable && field.default === null) {
        problems.push({ path: field.name, message: 'is required' });
      }
      continue;
    }
    const read = readInput(field, input);
    if (read.ok) values[field.name] = read.value;
    else problems.push({ path: field.name, message: read.message });
  }
  return problems.length === 0 ? { ok: true, values } : { ok: false, problems };
}

/** A stored value as the text of a table cell or an input. */
export function displayText(field: Field, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (field.type !== 'json' && typeof value === 'string') return value;
  return JSON.stringify(value);
}
