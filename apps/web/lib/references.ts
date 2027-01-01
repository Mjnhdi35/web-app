/** Names the records a relation field can point at. */
import type { Row, Table } from '@web-app/sdk';

export interface Reference {
  readonly options: readonly { readonly value: string; readonly label: string }[];
  /** Whether every record of the target is listed, so one can be picked from the list. */
  readonly complete: boolean;
}

export type References = Readonly<Record<string, Reference>>;

/**
 * A record is named by the display column of its table; without one, or without a value
 * there, by the table and its id. A name two records share also shows the id.
 */
export function referenceOptions(target: Table, records: readonly Row[]): Reference['options'] {
  const column = target.displayColumn;
  const named = records.map((record) => {
    const value = String(record['id']);
    const name = column === undefined ? undefined : record[column];
    return { value, name: typeof name === 'string' && name !== '' ? name : undefined };
  });
  const names = named.map((record) => record.name);
  return named.map(({ value, name }) => {
    if (name === undefined) return { value, label: `${target.label ?? target.name} ${value}` };
    const shared = names.indexOf(name) !== names.lastIndexOf(name);
    return { value, label: shared ? `${name} (${value})` : name };
  });
}
