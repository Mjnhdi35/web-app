/**
 * Turns what a person types into the value of a field. The rules mirror those of the core,
 * which stays the authority: a check here only gives an early message.
 */
import type { Field, FieldProblem, Table } from '@web-app/sdk';
import { check, z } from '@web-app/validation';

export type InputKind =
  'text' | 'textarea' | 'number' | 'switch' | 'date' | 'datetime' | 'json' | 'reference';

/** What a form holds for one field; `null` is an emptied value. */
export type Input = string | boolean | null;

export type Read =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

export const editableFields = (table: Table): Field[] =>
  table.columns.filter((field) => !field.identity && field.hidden !== true);

export function inputKind(field: Field, table: Table): InputKind {
  const refers = table.relations.some((r) => r.kind === 'many_to_one' && r.column === field.name);
  if (refers) return 'reference';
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
    case 'string':
    case 'uuid':
      return 'text';
  }
}

const INT32 = 2n ** 31n;
const INT64 = 2n ** 63n;

const refused = (message: string): Read => ({ ok: false, message });
const accepted = (value: unknown): Read => ({ ok: true, value });
const wrongType = (field: Field) => refused(`must be of type ${field.type}`);

function bounded(field: Field, value: number | string): Read {
  const number = Number(value);
  if (field.min !== undefined && number < field.min) {
    return refused(`must be at least ${String(field.min)}`);
  }
  if (field.max !== undefined && number > field.max) {
    return refused(`must be at most ${String(field.max)}`);
  }
  return accepted(value);
}

function whole(text: string, limit: bigint): boolean {
  return /^-?\d+$/.test(text) && BigInt(text) >= -limit && BigInt(text) < limit;
}

function formatted(field: Field, text: string, schema: z.ZodType): Read {
  return check(schema, text).ok ? accepted(text) : wrongType(field);
}

export function readInput(field: Field, input: Input): Read {
  if (input === null) return field.nullable ? accepted(null) : refused('may not be empty');
  if (typeof input === 'boolean') {
    return field.type === 'boolean' ? accepted(input) : wrongType(field);
  }
  // Empty text is a value of a text field, and no value of any other.
  if (input === '' && field.type !== 'string' && field.type !== 'text') {
    return readInput(field, null);
  }
  switch (field.type) {
    case 'integer':
      return whole(input, INT32) ? bounded(field, Number(input)) : wrongType(field);
    // Kept as text, which loses no digit.
    case 'bigint':
      return whole(input, INT64) ? bounded(field, input) : wrongType(field);
    case 'decimal':
      return /^-?\d+(\.\d+)?$/.test(input) ? bounded(field, input) : wrongType(field);
    case 'float': {
      const number = Number(input);
      return input.trim() !== '' && Number.isFinite(number)
        ? bounded(field, number)
        : wrongType(field);
    }
    case 'string':
      if (field.length !== null && input.length > field.length) {
        return refused(`must be of type string of at most ${String(field.length)} characters`);
      }
      return accepted(input);
    case 'text':
      return accepted(input);
    case 'boolean':
      return wrongType(field);
    case 'date':
      return formatted(field, input, z.iso.date());
    case 'datetime':
      return formatted(field, input, z.iso.datetime({ offset: true }));
    case 'uuid':
      return formatted(field, input, z.uuid());
    case 'json':
      try {
        const value: unknown = JSON.parse(input);
        return value === null ? readInput(field, null) : accepted(value);
      } catch {
        return wrongType(field);
      }
  }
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
      if (!partial && !field.nullable && field.default === null) {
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
