/** The access that the role of a user gives (ADR 0011). */
import { type Row, SchemaError, storedFilter } from '@web-app/model';
import type { Adapter, SchemaReader } from '@web-app/database';
import {
  type DefinitionCache,
  FIELDS,
  ID_FIELD,
  PERMISSION_FIELDS,
  PERMISSIONS,
  RevisionCache,
  TABLES,
  USERS,
} from '@web-app/metadata';
import {
  type Access,
  anonymous,
  type Caller,
  everything,
  type Grant,
  isAdministrator,
} from './access.ts';

/** Puts the id of the caller where a filter asks for it. */
export function forUser(value: unknown, userId: number): unknown {
  if (Array.isArray(value)) return value.map((item) => forUser(item, userId));
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value);
  if (entries.length === 1 && entries[0]?.[0] === '$user' && entries[0][1] === 'id') return userId;
  return Object.fromEntries(entries.map(([key, item]) => [key, forUser(item, userId)]));
}

/** The columns as they are now, so that no name is matched with a stale id. */
export function columnsOf(
  adapter: Adapter,
  table: string,
): Promise<{ tableId: number; columns: Row[] }> {
  return adapter.readSchema(async (reader) => {
    const [record] = await reader.find(TABLES, { name: table });
    const tableId = Number(record?.['id']);
    return { tableId, columns: await columnsIn(reader, tableId) };
  });
}

/** The same in a read that has begun, for a table whose id is known. */
export async function columnsIn(reader: SchemaReader, tableId: number): Promise<Row[]> {
  return [{ id: ID_FIELD, name: 'id' }, ...(await reader.find(FIELDS, { table_id: tableId }))];
}

/** What a role was given for one action on one table, as it was at one moment. */
interface Stored {
  readonly filter: unknown;
  readonly columns: readonly Row[];
  /** The ids of the fields it lists; undefined when it has all of them. */
  readonly fields: ReadonlySet<unknown> | undefined;
}

async function readStored(
  reader: SchemaReader,
  role: number,
  table: string,
  action: string,
): Promise<Stored | undefined> {
  const [record] = await reader.find(TABLES, { name: table });
  if (record === undefined) return undefined;
  const tableId = Number(record['id']);
  const [found] = await reader.find(PERMISSIONS, { role_id: role, table_id: tableId, action });
  if (found === undefined) return undefined;
  const listed =
    found['all_fields'] === true
      ? undefined
      : await reader.find(PERMISSION_FIELDS, { permission_id: Number(found['id']) });
  return {
    filter: found['filter'] ?? null,
    columns: await columnsIn(reader, tableId),
    fields: listed && new Set(listed.map((row) => row['field_id'])),
  };
}

function grantOf({ filter, columns, fields }: Stored, table: string, userId: number): Grant {
  const names = new Map(columns.map((c) => [c['id'], String(c['name'])]));
  const nameOf = (id: number): string => {
    const name = names.get(id);
    if (name === undefined) throw new Error(`${table}: a filter names a missing column`);
    return name;
  };
  return {
    filter: filter === null ? undefined : storedFilter(nameOf).parse(forUser(filter, userId)),
    fields:
      fields && new Set(columns.filter((c) => fields.has(c['id'])).map((c) => String(c['name']))),
  };
}

export class AccessCheck {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;
  readonly #stored = new RevisionCache<Stored>();

  constructor({
    adapter,
    definitions,
  }: {
    readonly adapter: Adapter;
    readonly definitions: DefinitionCache;
  }) {
    this.#adapter = adapter;
    this.#definitions = definitions;
  }

  /** Reads the role and the revision when they are asked for, so make one for each request. */
  for(caller: Caller): Access {
    if (isAdministrator(caller)) return everything;
    if (caller === anonymous) {
      return (table, wanted) =>
        Promise.reject(new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden'));
    }
    // The environment token is an administrator, so what is left is a signed-in user.
    if (typeof caller === 'string') throw new Error(`no access is defined for ${caller}`);
    const { userId } = caller;
    let now: Promise<{ readonly revision: number; readonly role: unknown }> | undefined;
    return async (table, wanted) => {
      now ??= this.#now(userId);
      const { revision, role } = await now;
      const stored =
        typeof role === 'number'
          ? await this.#stored.get(revision, `${String(role)} ${wanted} ${table.name}`, () =>
              this.#adapter.readSchema((reader) => readStored(reader, role, table.name, wanted)),
            )
          : undefined;
      if (stored === undefined) {
        throw new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden');
      }
      return grantOf(stored, table.name, userId);
    };
  }

  async #now(userId: number): Promise<{ readonly revision: number; readonly role: unknown }> {
    const [user] = await this.#adapter.readSchema((reader) => reader.find(USERS, { id: userId }));
    return { revision: await this.#definitions.revision(), role: user?.['role_id'] };
  }
}
