/** Writes checked records, with their hooks before and after them. */
import { randomUUIDv7 } from 'node:crypto';
import {
  AdapterError,
  problems,
  type Row,
  SchemaError,
  type TableDefinition,
  ValidationError,
} from '@web-app/model';
import type { RecordId, RecordWriter } from '@web-app/database';
import type { Draft } from './drafts.ts';
import type { WriteEvent, WriteHooks } from './hooks.ts';
import { inFields } from './refusals.ts';
import { identifiedBy } from './targets.ts';

/** Who writes, and when. */
export interface Stamp {
  readonly actor: number | null;
  readonly now: string;
}

export interface Created {
  readonly draft: Draft;
  readonly id: RecordId;
}

interface Pending {
  readonly draft: Draft;
  /** The record this one is nested in, once that has been inserted. */
  readonly parentId?: RecordId;
}

interface Prepared {
  readonly draft: Draft;
  /** Known before the insert, unless the database counts. */
  readonly id: string | undefined;
  readonly values: Row;
  readonly row: Row;
}

/** The values the server sets itself (ADR 0021); an update leaves the creation alone. */
export function automatic(
  definition: TableDefinition,
  action: 'create' | 'update',
  { actor, now }: Stamp,
): Row {
  return Object.fromEntries(
    definition.columns.flatMap(({ name, auto }) => {
      if (auto === undefined || (action === 'update' && auto.startsWith('created'))) return [];
      return [[name, auto.endsWith('_at') ? now : actor]];
    }),
  );
}

/** Lets a hook replace the values, and checks what it returns. */
export async function replaced(
  hooks: WriteHooks,
  event: WriteEvent,
  definition: TableDefinition,
  path: (field: string) => string,
  options: { partial?: boolean; parentColumn?: string },
): Promise<Row> {
  const values = await hooks.before?.(event);
  if (values === undefined) return event.values ?? {};
  const found = problems(definition, values, path, options);
  if (found.length > 0) throw new ValidationError(found);
  return values;
}

const pathIn = (draft: Draft) => (name: string) => `${draft.path}.${name}`;

/** The error of an insert, told at the record that caused it. */
function refusedInsert(
  error: unknown,
  definition: TableDefinition,
  prepared: readonly Prepared[],
): unknown {
  const at = error instanceof AdapterError ? (error.row ?? 0) : 0;
  const failed = prepared[at]?.draft;
  if (failed === undefined) return error;
  // Told apart from a wrong value: whoever sends a record again learns that it was saved.
  if (error instanceof AdapterError && error.kind === 'duplicate_value') {
    const broken = definition.constraints.find((c) => c.name === error.constraint);
    if (broken?.kind === 'primary_key') {
      return new SchemaError(`${failed.path}: a record with this id exists`, 'conflict');
    }
  }
  return inFields(error, definition, pathIn(failed));
}

export class Inserter {
  readonly #writer: RecordWriter;
  readonly #hooks: WriteHooks;
  readonly #stamp: Stamp;

  constructor(writer: RecordWriter, hooks: WriteHooks, stamp: Stamp) {
    this.#writer = writer;
    this.#hooks = hooks;
    this.#stamp = stamp;
  }

  /**
   * Inserts level by level, because a nested record refers to the one around it.
   * The records given come first and in their order; `parentId` is the one they all belong to.
   */
  async insert(drafts: readonly Draft[], parentId?: RecordId): Promise<Created[]> {
    const created: Created[] = [];
    let level: Pending[] = drafts.map((draft) =>
      parentId === undefined ? { draft } : { draft, parentId },
    );
    while (level.length > 0) {
      const next: Pending[] = [];
      for (const records of Map.groupBy(level, (p) => p.draft.definition.name).values()) {
        const [first] = records;
        if (first === undefined) continue;
        for (const made of await this.#together(first.draft.definition, records)) {
          created.push(made);
          next.push(...made.draft.children.map((draft) => ({ draft, parentId: made.id })));
        }
      }
      level = next;
    }
    return created;
  }

  /** Records of one table in one statement. */
  async #together(definition: TableDefinition, records: readonly Pending[]): Promise<Created[]> {
    const table = definition.name;
    const prepared = await this.#prepare(definition, records);
    let numbers: readonly RecordId[];
    try {
      numbers = await this.#writer.insertMany(
        definition,
        prepared.map(({ row }) => row),
      );
    } catch (error) {
      throw refusedInsert(error, definition, prepared);
    }
    const created: Created[] = [];
    for (const [index, { draft, id: own, values }] of prepared.entries()) {
      const id = own ?? numbers[index];
      if (id === undefined) throw new Error(`${table}: the database returned too few ids`);
      await this.#hooks.after?.({ table, action: 'create', values, ids: [id] });
      created.push({ draft, id });
    }
    return created;
  }

  async #prepare(definition: TableDefinition, records: readonly Pending[]): Promise<Prepared[]> {
    // Ids made in one millisecond are in no order; sorted, they follow the order of the records.
    const fresh =
      identifiedBy(definition) === 'uuid' ? records.map(() => randomUUIDv7()).sort() : [];
    const own = automatic(definition, 'create', this.#stamp);
    const prepared: Prepared[] = [];
    for (const [index, { draft, parentId }] of records.entries()) {
      const { parentColumn } = draft;
      const event = { table: definition.name, action: 'create', values: draft.values } as const;
      const options = parentColumn === undefined ? {} : { parentColumn };
      const values = await replaced(this.#hooks, event, definition, pathIn(draft), options);
      const link = parentColumn === undefined ? {} : { [parentColumn]: parentId };
      const given = values['id'];
      // Lower case is the form the database gives back.
      const id = typeof given === 'string' ? given.toLowerCase() : fresh[index];
      const named = id === undefined ? {} : { id };
      prepared.push({ draft, id, values, row: { ...values, ...own, ...link, ...named } });
    }
    return prepared;
  }
}
