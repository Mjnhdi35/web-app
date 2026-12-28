/** Roles, their permissions and the access they give (ADR 0011). */
import * as z from '@web-app/zod';
import { actions, type Access, type Grant } from '../security/access.ts';
import type { Adapter } from '../database/adapter.ts';
import { condition } from '../changes/requests.ts';
import { checkValues } from '../schema/column-types.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import { SchemaError, ValidationError } from '../errors.ts';
import {
  countConditions,
  MAX_CONDITIONS,
  storedFilter,
  tooManyConditions,
  toStored,
  type Filter,
} from '../records/filter.ts';
import { COLUMNS, PERMISSIONS, TABLES, type Row, type TableDefinition } from '../schema/types.ts';

const ROLES = 'sys_roles';
const USER_ROLES = 'sys_user_roles';
const USERS = 'sys_users';

const newRole = z.strictObject({
  name: z.string().min(1).max(63),
  description: z.string().max(1000).optional(),
});
const roleChoice = z.strictObject({ roleId: z.int() });
const newGrant = z.strictObject({
  filter: z.unknown().optional(),
  // An empty list would read as "all" to some and "none" to others.
  fields: z.array(z.string()).min(1).optional(),
});
const action = z.enum(actions);

export interface Roles {
  /** The inputs are checked here, so they may come straight from a request. */
  createRole(input: unknown): Promise<number>;
  deleteRole(id: number): Promise<void>;
  /** Replaces what the role had for this table and action. */
  grant(roleId: number, table: string, action: string, input: unknown): Promise<void>;
  revoke(roleId: number, table: string, action: string): Promise<void>;
  setUserRole(userId: number, input: unknown): Promise<void>;
  removeUserRole(userId: number): Promise<void>;
  /** Reads the grants when they are asked for, so make one for each request. */
  accessOf(userId: number): Access;
}

function parse<T>(schema: z.ZodType<T>, input: unknown, expected: string): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError([], `give ${expected}`);
}

/** Puts the id of the caller where a filter asks for it. */
function forUser(value: unknown, userId: number): unknown {
  if (Array.isArray(value)) return value.map((item) => forUser(item, userId));
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value);
  if (entries.length === 1 && entries[0]?.[0] === '$user' && entries[0][1] === 'id') return userId;
  return Object.fromEntries(entries.map(([key, item]) => [key, forUser(item, userId)]));
}

/** The filter as it is stored: columns by id, and `$user` left in place. */
function byColumnId(value: unknown, idOf: (name: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => byColumnId(item, idOf));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) =>
      key === 'column' ? ['column_id', idOf(item)] : [key, byColumnId(item, idOf)],
    ),
  );
}

/** A filter on the columns of the table, with values they can hold. */
function checkedFilter(table: TableDefinition, input: unknown): Filter {
  const result = condition.safeParse(forUser(input, 1));
  if (!result.success) throw new ValidationError([], 'the filter is not valid');
  if (countConditions(result.data) > MAX_CONDITIONS) {
    throw new ValidationError([], tooManyConditions);
  }
  checkValues(result.data, (name) => {
    const column = table.columns.find((c) => c.name === name);
    if (column === undefined) throw new ValidationError([], `${table.name}: no field ${name}`);
    return column;
  });
  return result.data;
}

export function createRoles(adapter: Adapter, definitions: DefinitionCache): Roles {
  const tableOf = async (name: string): Promise<TableDefinition> => {
    const definition = await definitions.get(name);
    if (definition === undefined)
      throw new SchemaError(`${name}: no table with that name`, 'not_found');
    return definition;
  };
  const find = (table: string, where: Readonly<Record<string, string | number>>) =>
    adapter.readSchema((reader) => reader.find(table, where));
  const existing = async (table: string, id: number, what: string): Promise<void> => {
    if ((await find(table, { id })).length === 0) {
      throw new SchemaError(`no ${what} with that id`, 'not_found');
    }
  };
  /** The columns as they are now, so that no name is matched with a stale id. */
  const columnsOf = async (table: string): Promise<{ tableId: number; columns: Row[] }> => {
    const [record] = await find(TABLES, { name: table });
    const tableId = Number(record?.['id']);
    return { tableId, columns: await find(COLUMNS, { table_id: tableId }) };
  };
  const equals = (column: string, value: number | string): Filter => ({ column, op: 'eq', value });

  /** The permission of a role, as ids, for a user table named in a request. */
  const addressed = async (roleId: number, table: string, wanted: string) => {
    const given = parse(action, wanted, `one of the actions ${actions.join(', ')}`);
    if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables are not granted`);
    const definition = await tableOf(table);
    await existing(ROLES, roleId, 'role');
    const { tableId, columns } = await columnsOf(table);
    const same: Filter = {
      and: [equals('role_id', roleId), equals('table_id', tableId), equals('action', given)],
    };
    return { definition, tableId, columns, same, action: given };
  };

  const load = async (
    roleId: number,
    table: TableDefinition,
    wanted: string,
    userId: number,
  ): Promise<Grant> => {
    const { tableId, columns } = await columnsOf(table.name);
    const where = { role_id: roleId, table_id: tableId, action: wanted };
    const [permission] = await find(PERMISSIONS, where);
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
    const fields: unknown = permission['fields'] ?? null;
    return {
      filter: stored === null ? undefined : storedFilter(nameOf).parse(forUser(stored, userId)),
      fields: Array.isArray(fields)
        ? new Set(columns.filter((c) => fields.includes(c['id'])).map((c) => String(c['name'])))
        : undefined,
    };
  };

  return {
    async createRole(input) {
      const given = parse(newRole, input, 'a name and, if wanted, a description');
      const roles = await tableOf(ROLES);
      return adapter.writeRecords((writer) =>
        writer.insert(roles, { name: given.name, description: given.description ?? null }),
      );
    },

    async deleteRole(id) {
      const roles = await tableOf(ROLES);
      const removed = await adapter.writeRecords((writer) =>
        writer.delete(roles, equals('id', id)),
      );
      if (removed.length === 0) throw new SchemaError('no role with that id', 'not_found');
    },

    async grant(roleId, table, wanted, input) {
      const given = parse(newGrant, input, 'a filter and a list of fields, both if wanted');
      const found = await addressed(roleId, table, wanted);
      const idOf = (name: unknown) => found.columns.find((c) => c['name'] === name)?.['id'];
      let filter: unknown = null;
      if (given.filter !== undefined) {
        const columnId = (name: string) => Number(idOf(name));
        // Checked through the same path that reads it back.
        toStored(checkedFilter(found.definition, given.filter), columnId);
        filter = byColumnId(given.filter, idOf);
      }
      const fields = given.fields?.map((name) => {
        const id = idOf(name);
        if (id === undefined) throw new ValidationError([], `${table}: no field ${name}`);
        return id;
      });
      const permissions = await tableOf(PERMISSIONS);
      await adapter.writeRecords(async (writer) => {
        await writer.delete(permissions, found.same);
        await writer.insert(permissions, {
          role_id: roleId,
          table_id: found.tableId,
          action: found.action,
          filter,
          fields: fields ?? null,
        });
      });
    },

    async revoke(roleId, table, wanted) {
      const { same } = await addressed(roleId, table, wanted);
      const permissions = await tableOf(PERMISSIONS);
      const removed = await adapter.writeRecords((writer) => writer.delete(permissions, same));
      if (removed.length === 0) throw new SchemaError('no such permission', 'not_found');
    },

    async setUserRole(userId, input) {
      const { roleId } = parse(roleChoice, input, 'a roleId');
      await existing(USERS, userId, 'user');
      await existing(ROLES, roleId, 'role');
      const userRoles = await tableOf(USER_ROLES);
      await adapter.writeRecords(async (writer) => {
        await writer.delete(userRoles, equals('user_id', userId));
        await writer.insert(userRoles, { user_id: userId, role_id: roleId });
      });
    },

    async removeUserRole(userId) {
      const userRoles = await tableOf(USER_ROLES);
      const removed = await adapter.writeRecords((writer) =>
        writer.delete(userRoles, equals('user_id', userId)),
      );
      if (removed.length === 0) throw new SchemaError('the user has no role', 'not_found');
    },

    accessOf(userId) {
      let role: Promise<Row | undefined> | undefined;
      const grants = new Map<string, Promise<Grant>>();
      return async (table, wanted) => {
        role ??= find(USER_ROLES, { user_id: userId }).then(([record]) => record);
        const record = await role;
        if (record === undefined) {
          throw new SchemaError(`${table.name}: ${wanted} is not granted`, 'forbidden');
        }
        const key = `${table.name} ${wanted}`;
        const grant = grants.get(key) ?? load(Number(record['role_id']), table, wanted, userId);
        grants.set(key, grant);
        return grant;
      };
    },
  };
}
