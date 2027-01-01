/** Paging by the last record of a page, which stays fast and exact however deep it goes. */
import { check, scalar, z } from '@web-app/validation';
import {
  checkValues,
  type ColumnModel,
  type Condition,
  type Row,
  type Scalar,
  type TableDefinition,
} from '@web-app/model';
import type { Selection } from '@web-app/database';
import { columnOf, refuse } from './readable.ts';

type Order = Selection['sort'];

const keySchema = z.strictObject({
  order: z.array(z.tuple([z.string(), z.boolean()])),
  values: z.array(scalar.nullable()),
});

const signature = (order: Order) =>
  order.map(({ column, descending }): [string, boolean] => [column, descending]);

/** Names the place after a record. It holds only fields the caller sorted by, so may read. */
export function keyAfter(row: Row, order: Order): string {
  const values = order.map(({ column }) => {
    const value = check(scalar.nullable(), row[column]);
    if (!value.ok) throw refuse(`${column}: pages cannot follow a field of this type`);
    return value.value;
  });
  return Buffer.from(JSON.stringify({ order: signature(order), values })).toString('base64url');
}

function read(key: string): unknown {
  try {
    return JSON.parse(Buffer.from(key, 'base64url').toString());
  } catch {
    return undefined;
  }
}

/** Conditions of which one holds for a record that comes later by this field alone. */
function laterBy(
  { name: column, is_nullable }: ColumnModel,
  descending: boolean,
  value: Scalar | null,
): Condition[] {
  // An empty value counts as the greatest.
  if (value === null) return descending ? [{ column, op: 'is_null', value: false }] : [];
  const later: Condition = { column, op: descending ? 'lt' : 'gt', value };
  return !descending && is_nullable ? [later, { column, op: 'is_null', value: true }] : [later];
}

/** The records that come after the one the key was made of. The order ends with the id. */
export function pastKey(table: TableDefinition, order: Order, key: string): Condition {
  const parsed = check(keySchema, read(key));
  if (!parsed.ok || parsed.value.values.length !== order.length) throw refuse('after is not valid');
  const { order: made, values } = parsed.value;
  if (JSON.stringify(made) !== JSON.stringify(signature(order))) {
    throw refuse('after was made for another order');
  }

  const fields = order.map(({ column: name, descending }, index) => {
    const column = columnOf(table, name);
    const value = values[index] ?? null;
    if (value !== null) checkValues({ column: name, op: 'eq', value }, () => column);
    return { column, descending, value };
  });
  // From the id to the first field: later in this field, or equal and later in the next ones.
  const past = fields.reduceRight<Condition[]>((next, { column, descending, value }) => {
    const later = laterBy(column, descending, value);
    if (next.length === 0) return later;
    const same: Condition =
      value === null
        ? { column: column.name, op: 'is_null', value: true }
        : { column: column.name, op: 'eq', value };
    return [...later, { and: [same, { or: next }] }];
  }, []);

  // Says the same of the first field once more, in a form an index can start from.
  const [first] = fields;
  if (first === undefined || first.value === null) return { or: past };
  const { column, descending, value } = first;
  if (!descending && column.is_nullable) return { or: past };
  return { and: [{ column: column.name, op: descending ? 'lte' : 'gte', value }, { or: past }] };
}
