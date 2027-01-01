/** The access that the role of a user gives (ADR 0011). */
import { type Row, SchemaError, storedFilter, type TableDefinition } from '@web-app/model';
import type { Adapter, SchemaReader } from '@web-app/database';
import { FIELDS, ID_FIELD, PERMISSION_FIELDS, PERMISSIONS, TABLES, USERS } from '@web-app/metadata';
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

export class AccessCheck {
  readonly #adapter: Adapter;

  constructor({ adapter }: { readonly adapter: Adapter }) {
    this.#adapter = adapter;
  }

  /** Reads the grants when they are asked for, so make one for each request. */
  for(caller: Caller): Access {
    if (isAdministrator(caller)) return everything;
    if (caller === anonymous) {
      return (table, wanted) =>
        Promise.reject(new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden'));
    }
    // The environment token is an administrator, so what is left is a signed-in user.
    if (typeof caller === 'string') throw new Error(`no access is defined for ${caller}`);
    const { userId } = caller;
    let role: Promise<Row | undefined> | undefined;
    const grants = new Map<string, Promise<Grant>>();
    return async (table, wanted) => {
      role ??= this.#find(USERS, { id: userId }).then(([record]) => record);
      const record = await role;
      const roleId = record?.['role_id'];
      if (typeof roleId !== 'number') {
        throw new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden');
      }
      const key = `${table.name} ${wanted}`;
      const grant = grants.get(key) ?? this.#load(roleId, table, wanted, userId);
      grants.set(key, grant);
      return grant;
    };
  }

  #find(table: string, where: Readonly<Record<string, string | number>>): Promise<Row[]> {
    return this.#adapter.readSchema((reader) => reader.find(table, where));
  }

  async #load(
    roleId: number,
    table: TableDefinition,
    wanted: string,
    userId: number,
  ): Promise<Grant> {
    const { tableId, columns } = await columnsOf(this.#adapter, table.name);
    const where = { role_id: roleId, table_id: tableId, action: wanted };
    const [permission] = await this.#find(PERMISSIONS, where);
    if (permission === undefined) {
      throw new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden');
    }
    const names = new Map(columns.map((c) => [c['id'], String(c['name'])]));
    const nameOf = (id: number): string => {
      const name = names.get(id);
      if (name === undefined) throw new Error(`${table.name}: a filter names a missing column`);
      return name;
    };
    const stored: unknown = permission['filter'] ?? null;
    let fields: Set<unknown> | undefined;
    if (permission['all_fields'] !== true) {
      const listed = await this.#find(PERMISSION_FIELDS, {
        permission_id: Number(permission['id']),
      });
      fields = new Set(listed.map((row) => row['field_id']));
    }
    return {
      filter: stored === null ? undefined : storedFilter(nameOf).parse(forUser(stored, userId)),
      fields:
        fields === undefined
          ? undefined
          : new Set(columns.filter((c) => fields.has(c['id'])).map((c) => String(c['name']))),
    };
  }
}
