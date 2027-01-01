/** The schema as it will be at one point of a plan, and where its data is now. */
import { type ColumnModel, filterColumns, SchemaError, type TableDefinition } from '@web-app/model';
import type { SchemaReader } from '@web-app/database';
import { refusal } from './refusal.ts';

/** `origin` is the present name of what holds the values; null for what the plan makes. */
export interface DraftColumn {
  readonly origin: string | null;
  model: ColumnModel;
}

export interface DraftConstraint {
  readonly kind: 'primary_key' | 'unique' | 'foreign_key' | 'check';
  // Columns are held as objects, so a rename keeps the link.
  readonly columns: readonly DraftColumn[];
  /** The referenced table: its present name, or the planned table. */
  readonly target?: DraftTable | string;
}

export interface DraftTable {
  readonly origin: string | null;
  readonly columns: Map<string, DraftColumn>;
  readonly constraints: Map<string, DraftConstraint>;
  /** `plain`: the flag of one field says it all. */
  readonly indexes: Map<
    string,
    { readonly columns: readonly DraftColumn[]; readonly plain: boolean }
  >;
  readonly relations: Set<string>;
}

function drafted(definition: TableDefinition): DraftTable {
  const columns = new Map(
    definition.columns.map((model) => [model.name, { origin: model.name, model }]),
  );
  const pick = (names: readonly string[]) => names.flatMap((column) => columns.get(column) ?? []);
  return {
    origin: definition.name,
    columns,
    constraints: new Map(
      definition.constraints.map((c): [string, DraftConstraint] => [
        c.name,
        {
          kind: c.kind,
          columns: pick(c.kind === 'check' ? filterColumns(c.condition) : c.columns),
          ...(c.kind === 'foreign_key' ? { target: c.references.table } : {}),
        },
      ]),
    ),
    indexes: new Map(
      definition.indexes.map((i) => {
        const own = pick(i.columns.map((column) => column.name));
        const plain = i.columns.length === 1 && i.columns[0]?.descending === false;
        return [i.name, { columns: own, plain }];
      }),
    ),
    relations: new Set(definition.relations.map((r) => r.name)),
  };
}

const ADDED = 'new:';

/** Whether the plan itself adds the constraint or index with this key. */
export const isAdded = (key: string): boolean => key.startsWith(ADDED);

export class Draft {
  readonly reader: SchemaReader;
  /** The tables looked at so far by their planned name; null where there is none. */
  readonly tables = new Map<string, DraftTable | null>();
  #added = 0;

  constructor(reader: SchemaReader) {
    this.reader = reader;
  }

  async find(name: string): Promise<DraftTable | null> {
    const known = this.tables.get(name);
    if (known !== undefined) return known;
    const definition = await this.reader.loadTable(name);
    const table = definition === undefined ? null : drafted(definition);
    this.tables.set(name, table);
    return table;
  }

  async existing(name: string): Promise<DraftTable> {
    const table = await this.find(name);
    if (table === null) throw new SchemaError(`${name}: no table with that name`, 'not_found');
    return table;
  }

  /** `input` is where the change gives the name. */
  async requireFree(name: string, input = 'table'): Promise<void> {
    for (const prefix of ['sys_', 'pg_']) {
      // PostgreSQL finds its own `pg_` tables before one of ours with the same name.
      if (name.startsWith(prefix)) {
        throw refusal(name, `names with ${prefix} are reserved`, input);
      }
    }
    if ((await this.find(name)) !== null) {
      const other = await this.#freeLike(name);
      const hint = other === undefined ? '' : `; ${other} is free`;
      throw refusal(name, `the table already exists${hint}`, input);
    }
  }

  async #freeLike(name: string): Promise<string | undefined> {
    for (let number = 2; number < 10; number += 1) {
      const other = `${name.slice(0, 61)}_${String(number)}`;
      if ((await this.find(other)) === null) return other;
    }
    return undefined;
  }

  /** A key for a constraint or index that has no name before it is made. */
  nextKey(): string {
    this.#added += 1;
    return `${ADDED}${String(this.#added)}`;
  }
}

export function columnIn(table: DraftTable, tableName: string, column: string): DraftColumn {
  const found = table.columns.get(column);
  if (found === undefined) throw new SchemaError(`${tableName}.${column}: no such column`);
  return found;
}

export function changeable(table: DraftTable, tableName: string, column: string): DraftColumn {
  const found = columnIn(table, tableName, column);
  if (found.model.identity) {
    throw new SchemaError(`${tableName}.${column}: the id column cannot be changed`);
  }
  return found;
}

/** Columns and relations share one set of names, because a query uses both. */
export function requireFreeName(
  table: DraftTable,
  tableName: string,
  name: string,
  input = 'name',
): void {
  if (table.columns.has(name) || table.relations.has(name)) {
    throw refusal(`${tableName}.${name}`, 'the name already exists', input);
  }
}

export const isIndexed = (table: DraftTable, column: DraftColumn): boolean =>
  [...table.indexes.values()].some((i) => i.plain && i.columns[0] === column);

export const inForeignKey = (table: DraftTable, column: DraftColumn): boolean =>
  [...table.constraints.values()].some(
    (c) => c.kind === 'foreign_key' && c.columns.includes(column),
  );

export const counted = (count: number): string => `${String(count)} record(s)`;
