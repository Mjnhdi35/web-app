'use client';

import { useQueries } from '@tanstack/react-query';
import type { Row, Table } from '@web-app/sdk';
import { api } from '../lib/client';
import { recordIdOf } from '../lib/record-id';
import { referenceOptions, type Option, type References } from '../lib/references';

/** Up to this many records are a plain list; more are searched on the server. */
const LISTED = 100;
const FOUND = 20;

const sorted = (target: Table) => [{ field: target.displayColumn ?? 'id', descending: false }];

/** Without a column that names them, records are found by their id alone. */
function matching({ displayColumn }: Table, text: string) {
  if (text === '') return {};
  if (displayColumn !== undefined) {
    return { filter: { column: displayColumn, op: 'contains', value: text } };
  }
  const id = recordIdOf(text);
  return { filter: { column: 'id', op: 'in', value: id === undefined ? [] : [id] } };
}

async function find(target: Table, text: string): Promise<readonly Option[]> {
  const page = await api.records.query(target.name, {
    sort: sorted(target),
    limit: FOUND,
    ...matching(target, text),
  });
  return referenceOptions(target, page.data);
}

async function named(name: string, ids: readonly unknown[]): Promise<readonly Option[]> {
  const target = await api.schema.table(name);
  const { data } = await api.records.query(name, {
    filter: { column: 'id', op: 'in', value: ids },
    limit: ids.length,
  });
  return referenceOptions(target, data);
}

type Relation = Table['relations'][number];

/** What a field that points at one record can hold. */
async function oneOf(name: string, held: unknown) {
  const target = await api.schema.table(name);
  const page = await api.records.query(name, { sort: sorted(target), limit: LISTED, total: true });
  const complete = (page.total ?? page.data.length) <= page.data.length;
  return {
    options:
      complete || held === null || held === undefined
        ? referenceOptions(target, page.data)
        : await named(name, [held]),
    complete,
    search: (text: string) => find(target, text),
  };
}

/** The records linked now, and how to find others. */
async function manyOf(table: string, { name, target }: Relation, id: string | number | undefined) {
  const other = await api.schema.table(target);
  const linked =
    id === undefined
      ? []
      : (
          await api.records.query(table, {
            filter: { column: 'id', op: 'eq', value: id },
            fields: ['id'],
            include: { [name]: {} },
          })
        ).data.flatMap((record) => record[name]);
  return {
    label: other.label ?? other.name,
    many: true as const,
    complete: false,
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the API lists the records of an included relation here
    options: referenceOptions(other, linked as Row[]),
    search: (text: string) => find(other, text),
  };
}

/** What the relations of one record can hold, under the name of the field or the relation. */
export function useReferences(
  definition: Table,
  id: string | number | undefined,
  record: Row | undefined,
) {
  const relations = definition.relations.filter(({ kind }) => kind !== 'one_to_many');
  return useQueries({
    queries: relations.map((relation) => ({
      // Under `records`, so a write to the target reads its names again.
      queryKey: ['records', relation.target, 'reference', definition.name, relation.name, id],
      queryFn: () =>
        relation.kind === 'many_to_one'
          ? oneOf(relation.target, record?.[relation.column])
          : manyOf(definition.name, relation, id),
      // What is typed is compared with these, so they stay as they are while the form is open.
      staleTime: Infinity,
      gcTime: 0,
    })),
    combine: (results) => {
      const references: References = Object.fromEntries(
        relations.flatMap((relation, index) => {
          const found = results[index]?.data;
          const key = relation.kind === 'many_to_one' ? relation.column : relation.name;
          return found === undefined ? [] : [[key, found]];
        }),
      );
      return {
        references,
        pending: results.some((result) => result.isPending),
        failure: results.find((result) => result.error !== null)?.error.message,
      };
    },
  });
}

/** The names of the records that the rows of one page point at. */
export function useNames(definition: Table, rows: readonly Row[]) {
  const relations = definition.relations.filter((relation) => relation.kind === 'many_to_one');
  return useQueries({
    queries: relations.map(({ target, column }) => {
      const ids = [...new Set(rows.map((row) => row[column]).filter((id) => id !== null))];
      return {
        queryKey: ['records', target, 'names', ids],
        queryFn: () => named(target, ids),
        enabled: ids.length > 0,
      };
    }),
    combine: (results) => ({
      nameOf: (field: string, value: unknown) =>
        results[relations.findIndex(({ column }) => column === field)]?.data?.find(
          (option) => option.value === String(value),
        )?.label,
      failure: results.find((result) => result.error !== null)?.error.message,
    }),
  });
}
