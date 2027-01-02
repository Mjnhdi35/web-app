/** Reads what was sent, and writes one request out as the steps it stands for. */
import { describeProblems, parse, z } from '@web-app/validation';
import { type ColumnModel, SchemaError } from '@web-app/model';
import { columnIn, type Draft, type DraftColumn, isAdded } from './draft.ts';
import { type Change, requestedChange, type Requested } from './requests.ts';

type RequestOf<K extends Requested['kind']> = Extract<Requested, { kind: K }>;

/** A change with the index of the one it was sent as. */
export interface Asked {
  readonly at: number;
  readonly change: Requested;
}
const uniqueOn = (table: string, ...columns: string[]): Change => ({
  kind: 'add_constraint',
  table,
  constraint: { kind: 'unique', columns },
});

/** A column of the type the target is identified by, and its relation. */
function referenceSteps(change: RequestOf<'add_reference'>, type: ColumnModel['type']): Change[] {
  const { table, target, reverseName, is_nullable, onDelete } = change;
  const column = `${change.name}_id`;
  return [
    { kind: 'add_column', table, column: { name: column, type, is_nullable, label: change.label } },
    { kind: 'add_relation', table, column, target, name: change.name, reverseName, onDelete },
  ];
}

function refuseEmptyDescription(change: RequestOf<'describe'>): void {
  const { table, column, description, label, displayColumn, values } = change;
  const ofTable = label !== undefined || displayColumn !== undefined;
  if (column !== undefined && ofTable) {
    throw new SchemaError(`${table}: label and displayColumn are of a table, not a column`);
  }
  if (description === undefined && !ofTable && values === undefined) {
    throw new SchemaError(`${table}: give a description, a label, a displayColumn or values`);
  }
}

/** Writes out the shorthands that need no look at the tables. */
function expand(change: Requested): Requested[] {
  if (change.kind === 'create_table') {
    const columns = change.columns.map((c) => ({ ...c, is_unique: undefined }));
    const unique = change.columns.filter((c) => c.is_unique === true);
    return [{ ...change, columns }, ...unique.map((c) => uniqueOn(change.table, c.name))];
  }
  if (change.kind === 'add_column' && change.column.is_unique === true) {
    const added = { ...change, column: { ...change.column, is_unique: undefined } };
    return [added, uniqueOn(change.table, change.column.name)];
  }
  if (change.kind === 'add_index' && change.is_unique) {
    if (change.columns.some((c) => c.descending)) {
      throw new SchemaError(`${change.table}: a unique rule has no direction`);
    }
    return [uniqueOn(change.table, ...change.columns.map((c) => c.name))];
  }
  if (change.kind === 'describe') refuseEmptyDescription(change);
  return [change];
}

export function parseChanges(changes: readonly unknown[]): Asked[] {
  return parse(
    z.array(requestedChange).min(1),
    changes,
    (problems) => new SchemaError(describeProblems(problems), 'invalid', problems),
  ).flatMap((sent, at) => expand(sent).map((change) => ({ at, change })));
}

/** The table in between, which no one has to name. Deleting a record deletes its links only. */
function linkSteps(
  { table, name, target, reverseName, label }: RequestOf<'link_tables'>,
  through: string,
): (Change | RequestOf<'add_reference'>)[] {
  const first = table.slice(0, 60);
  const second = target === table ? `other_${table}`.slice(0, 60) : target.slice(0, 60);
  const end = (to: string, name: string) =>
    ({
      kind: 'add_reference',
      table: through,
      name,
      target: to,
      is_nullable: false,
      onDelete: 'cascade',
    }) as const;
  const columns = [`${first}_id`, `${second}_id`] as const;
  return [
    { kind: 'create_table', table: through, label, idType: 'integer', columns: [] },
    end(table, first),
    end(target, second),
    uniqueOn(through, ...columns),
    {
      kind: 'add_many_to_many',
      table,
      name,
      through,
      column: columns[0],
      targetColumn: columns[1],
      reverseName,
    },
  ];
}

/** Drops what only this column carries; a rule over several columns still stands in the way. */
function removalSteps(
  table: Parameters<typeof columnIn>[0],
  { table: name, column }: RequestOf<'delete_column'>,
): Change[] {
  const found = columnIn(table, name, column);
  const alone = ([key, { columns }]: readonly [
    string,
    { readonly columns: readonly DraftColumn[] },
  ]) => !isAdded(key) && columns.length === 1 && columns[0] === found;
  return [
    ...[...table.constraints]
      .filter((entry) => entry[1].kind !== 'primary_key' && alone(entry))
      .map(([constraint]): Change => ({ kind: 'drop_constraint', table: name, constraint })),
    ...[...table.indexes]
      .filter(alone)
      .map(([index]): Change => ({ kind: 'drop_index', table: name, index })),
    { kind: 'delete_column', table: name, column },
  ];
}

/** The steps of a request, one after the other, because each may look at what the last made. */
export async function* writtenOut(draft: Draft, change: Requested): AsyncGenerator<Change> {
  if (change.kind === 'add_reference') {
    const target = await draft.existing(change.target);
    // The column takes the type of the target, which the same plan may make.
    yield* referenceSteps(change, columnIn(target, change.target, 'id').model.type);
  } else if (change.kind === 'link_tables') {
    const wanted = `${change.table}_${change.name}`.slice(0, 61);
    for (const step of linkSteps(change, await draft.freeName(wanted))) {
      yield* writtenOut(draft, step);
    }
  } else if (change.kind === 'delete_column' && change.withRules === true) {
    yield* removalSteps(await draft.existing(change.table), change);
  } else yield change;
}
