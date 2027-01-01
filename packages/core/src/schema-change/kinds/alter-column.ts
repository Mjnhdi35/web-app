import type { SchemaReader } from '../../database/adapter.ts';
import { FIELDS } from '../../metadata/system-tables.ts';
import { keepsStorage, sameType } from '../../model/column-types.ts';
import type { ColumnModel } from '../../model/definition.ts';
import { SchemaError } from '../../model/errors.ts';
import {
  changeable,
  counted,
  inForeignKey,
  type Draft,
  type DraftColumn,
  type DraftTable,
} from '../draft.ts';
import { altered, namesRecords } from '../requests.ts';
import { requireFillable, requireUnfiltered } from '../rules.ts';
import { clearDisplayField, fieldIds, fieldRecord, idOf } from '../stored-fields.ts';
import { verdict, type Cost, type Kind } from './kind.ts';

interface Alteration {
  readonly from: ColumnModel;
  readonly to: ColumnModel;
  /** The column as messages name it. */
  readonly where: string;
}

/** Where the values are now. */
interface Data {
  readonly table: string;
  readonly column: string;
}

const textTypes = new Set(['string', 'text']);

/** Whether a condition on the column means the same once every value is converted. */
function comparesAlike(from: ColumnModel, to: ColumnModel): boolean {
  if (keepsStorage(from, to) || (textTypes.has(from.type) && textTypes.has(to.type))) return true;
  if (to.type === 'bigint') return from.type === 'integer';
  // A decimal without a fixed scale rounds nothing.
  return (
    to.type === 'decimal' &&
    to.scale === null &&
    (from.type === 'integer' || from.type === 'bigint')
  );
}

/** A relation, a filter or a check may rest on the type. */
async function requireRetypable(
  draft: Draft,
  table: DraftTable,
  column: DraftColumn,
  { from, to, where }: Alteration,
): Promise<void> {
  if (inForeignKey(table, column)) throw new SchemaError(`${where}: a relation uses the column`);
  await requireUnfiltered(draft, table, column, where);
  const inCheck = [...table.constraints.values()].some(
    (c) => c.kind === 'check' && c.columns.includes(column),
  );
  if (inCheck && !comparesAlike(from, to)) {
    throw new SchemaError(`${where}: a check uses the column; drop it first`);
  }
}

async function requireFilled(reader: SchemaReader, data: Data, where: string): Promise<void> {
  const empty =
    (await reader.countRows(data.table)) - (await reader.countRows(data.table, data.column));
  if (empty > 0) throw new SchemaError(`${where}: ${counted(empty)} have no value`);
}

/** How many values the conversion alters. */
async function convertedLoss(
  reader: SchemaReader,
  data: Data,
  { to, where }: Alteration,
): Promise<number> {
  const { invalid, lossy } = await reader.countConversions(data.table, data.column, to);
  if (invalid > 0) throw new SchemaError(`${where}: ${String(invalid)} value(s) do not convert`);
  return lossy;
}

/** Stored values must pass what the field will ask of them. */
async function requireKeptRules(
  reader: SchemaReader,
  data: Data,
  { from, to, where }: Alteration,
): Promise<void> {
  if (to.format !== undefined && to.format !== from.format) {
    // The database cannot check a format as the core does.
    const held = await reader.countRows(data.table, data.column);
    if (held > 0) {
      throw new SchemaError(`${where}: a format needs an empty field; ${counted(held)} hold one`);
    }
  }
  if (to.choices !== undefined) {
    const condition = { column: data.column, op: 'in', value: to.choices } as const;
    const failing = await reader.countFailing(data.table, condition);
    if (failing > 0) {
      throw new SchemaError(`${where}: ${counted(failing)} hold none of the choices`);
    }
  }
  for (const [bound, op, side] of [
    [to.min, 'gte', 'below'],
    [to.max, 'lte', 'above'],
  ] as const) {
    if (bound === undefined) continue;
    const condition = { column: data.column, op, value: bound };
    const failing = await reader.countFailing(data.table, condition);
    if (failing > 0) {
      throw new SchemaError(`${where}: ${counted(failing)} are ${side} ${String(bound)}`);
    }
  }
}

function costOf(from: ColumnModel, to: ColumnModel): Cost {
  if (!keepsStorage(from, to)) return 'rewrite';
  return from.is_nullable && !to.is_nullable ? 'scan' : 'instant';
}

export const alterColumn: Kind<'alter_column'> = {
  async plan(draft, change) {
    const table = await draft.existing(change.table);
    const column = changeable(table, change.table, change.column);
    const from = column.model;
    const to = altered(from, change);
    requireFillable(change.table, to);
    const alteration = { from, to, where: `${change.table}.${change.column}` };
    const retyped = !sameType(from, to);
    if (retyped) await requireRetypable(draft, table, column, alteration);
    let lost = 0;
    if (table.origin !== null && column.origin !== null) {
      const { reader } = draft;
      const data = { table: table.origin, column: column.origin };
      if (from.is_nullable && !to.is_nullable) await requireFilled(reader, data, alteration.where);
      if (retyped) lost = await convertedLoss(reader, data, alteration);
      await requireKeptRules(reader, data, alteration);
    }
    column.model = to;
    return verdict(costOf(from, to), lost);
  },

  async apply({ writer, system }, change) {
    const tableId = await idOf(writer, change.table);
    const definition = await writer.loadTable(change.table);
    const from = definition?.columns.find((c) => c.name === change.column);
    if (from === undefined) throw new SchemaError(`${change.column}: no such column`);
    const to = altered(from, change);
    await writer.alterColumn(change.table, from, to);
    const id = (await fieldIds(writer, tableId))(change.column);
    await writer.update(system(FIELDS), { id }, fieldRecord(to));
    if (!namesRecords(to)) await clearDisplayField(writer, system, tableId, change.column);
    return [tableId];
  },
};
