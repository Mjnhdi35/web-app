/** Roles and their permissions (ADR 0011). */
import {
  check,
  z,
  type SysPermission,
  type SysPermissionField,
  type SysRole,
  type SysUser,
} from '@web-app/validation';
import type { Adapter } from '../database/adapter.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import { changedNow, createdNow } from '../metadata/system-records.ts';
import {
  ID_FIELD,
  PERMISSIONS,
  PERMISSION_FIELDS,
  ROLES,
  USERS,
} from '../metadata/system-tables.ts';
import { checkValues } from '../model/column-types.ts';
import { condition } from '../model/condition.ts';
import type { TableDefinition } from '../model/definition.ts';
import { SchemaError, ValidationError } from '../model/errors.ts';
import {
  countConditions,
  equals,
  type Filter,
  MAX_CONDITIONS,
  tooManyConditions,
  toStored,
} from '../model/filter.ts';
import { parse } from '../model/input.ts';
import { columnsOf, forUser } from './access-check.ts';
import { actions, type Caller, requireAdministrator } from './access.ts';

const newRole = z.strictObject({
  name: z.string().min(1).max(63),
  description: z.string().max(1000).optional(),
  is_administrator: z.boolean().optional(),
});
const roleChoice = z.strictObject({ roleId: z.int() });
const newGrant = z.strictObject({
  filter: z.unknown().optional(),
  // An empty list would read as "all" to some and "none" to others.
  fields: z.array(z.string()).min(1).optional(),
});
const action = z.enum(actions);

/** The filter as it is stored: columns by id, and `$user` left in place. */
export function byColumnId(value: unknown, idOf: (name: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => byColumnId(item, idOf));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) =>
      key === 'column' ? ['column_id', idOf(item)] : [key, byColumnId(item, idOf)],
    ),
  );
}

/** A filter on the columns of the table, with values they can hold. */
export function checkedFilter(table: TableDefinition, input: unknown): Filter {
  const result = check(condition, forUser(input, 1));
  if (!result.ok) throw new ValidationError([], 'the filter is not valid');
  if (countConditions(result.value) > MAX_CONDITIONS) {
    throw new ValidationError([], tooManyConditions);
  }
  checkValues(result.value, (name) => {
    const column = table.columns.find((c) => c.name === name);
    if (column === undefined) throw new ValidationError([], `${table.name}: no field ${name}`);
    return column;
  });
  return result.value;
}

export class RoleService {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;

  constructor({ adapter, definitions }: { adapter: Adapter; definitions: DefinitionCache }) {
    this.#adapter = adapter;
    this.#definitions = definitions;
  }

  /** The inputs are checked here, so they may come straight from a request. */
  async createRole(caller: Caller, input: unknown): Promise<number> {
    requireAdministrator(caller);
    const given = parse(
      newRole,
      input,
      'a name and, if wanted, a description and is_administrator',
    );
    const roles = await this.#tableOf(ROLES);
    return this.#adapter.writeRecords((writer) =>
      writer.insert(roles, {
        name: given.name,
        description: given.description ?? null,
        is_administrator: given.is_administrator ?? false,
        ...createdNow(),
      } satisfies Omit<SysRole, 'id'>),
    );
  }

  async deleteRole(caller: Caller, id: number): Promise<void> {
    requireAdministrator(caller);
    const roles = await this.#tableOf(ROLES);
    const removed = await this.#adapter.writeRecords((writer) =>
      writer.delete(roles, equals('id', id)),
    );
    if (removed.length === 0) throw new SchemaError('no role with that id', 'not_found');
  }

  /** Replaces what the role had for this table and action. */
  async grant(
    caller: Caller,
    roleId: number,
    table: string,
    wanted: string,
    input: unknown,
  ): Promise<void> {
    requireAdministrator(caller);
    const given = parse(newGrant, input, 'a filter and a list of fields, both if wanted');
    const found = await this.#addressed(roleId, table, wanted);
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
    const roles = await this.#tableOf(ROLES);
    const permissions = await this.#tableOf(PERMISSIONS);
    const permissionFields = await this.#tableOf(PERMISSION_FIELDS);
    // The id is always readable, so it needs no record.
    const listed = new Set(fields?.map(Number).filter((id) => id !== ID_FIELD));
    await this.#adapter.writeRecords(async (writer) => {
      await writer.delete(permissions, found.same);
      const permissionId = await writer.insert(permissions, {
        role_id: roleId,
        table_id: found.tableId,
        action: found.action,
        filter,
        all_fields: fields === undefined,
      } satisfies Omit<SysPermission, 'id'>);
      for (const fieldId of listed) {
        await writer.insert(permissionFields, {
          permission_id: permissionId,
          field_id: fieldId,
        } satisfies Omit<SysPermissionField, 'id'>);
      }
      await writer.update(roles, equals('id', roleId), changedNow());
    });
  }

  async revokeGrant(caller: Caller, roleId: number, table: string, wanted: string): Promise<void> {
    requireAdministrator(caller);
    const { same } = await this.#addressed(roleId, table, wanted);
    const permissions = await this.#tableOf(PERMISSIONS);
    const roles = await this.#tableOf(ROLES);
    const removed = await this.#adapter.writeRecords(async (writer) => {
      const ids = await writer.delete(permissions, same);
      if (ids.length > 0) await writer.update(roles, equals('id', roleId), changedNow());
      return ids;
    });
    if (removed.length === 0) throw new SchemaError('no such permission', 'not_found');
  }

  async assignRole(caller: Caller, userId: number, input: unknown): Promise<void> {
    requireAdministrator(caller);
    const { roleId } = parse(roleChoice, input, 'a roleId');
    await this.#existing(USERS, userId, 'user');
    await this.#existing(ROLES, roleId, 'role');
    const users = await this.#tableOf(USERS);
    await this.#adapter.writeRecords((writer) =>
      writer.update(users, equals('id', userId), {
        role_id: roleId,
        ...changedNow(),
      } satisfies Partial<SysUser>),
    );
  }

  async removeUserRole(caller: Caller, userId: number): Promise<void> {
    requireAdministrator(caller);
    const users = await this.#tableOf(USERS);
    const holder: Filter = {
      and: [equals('id', userId), { column: 'role_id', op: 'is_null', value: false }],
    };
    const changed = await this.#adapter.writeRecords((writer) =>
      writer.update(users, holder, { role_id: null, ...changedNow() }),
    );
    if (changed.length === 0) throw new SchemaError('the user has no role', 'not_found');
  }

  async #tableOf(name: string): Promise<TableDefinition> {
    const definition = await this.#definitions.get(name);
    if (definition === undefined)
      throw new SchemaError(`${name}: no table with that name`, 'not_found');
    return definition;
  }

  async #existing(table: string, id: number, what: string): Promise<void> {
    const found = await this.#adapter.readSchema((reader) => reader.find(table, { id }));
    if (found.length === 0) throw new SchemaError(`no ${what} with that id`, 'not_found');
  }

  /** The permission of a role, as ids, for a user table named in a request. */
  async #addressed(roleId: number, table: string, wanted: string) {
    const given = parse(action, wanted, `one of the actions ${actions.join(', ')}`);
    if (table.startsWith('sys_')) throw new SchemaError(`${table}: system tables are not granted`);
    const definition = await this.#tableOf(table);
    await this.#existing(ROLES, roleId, 'role');
    const { tableId, columns } = await columnsOf(this.#adapter, table);
    const same: Filter = {
      and: [equals('role_id', roleId), equals('table_id', tableId), equals('action', given)],
    };
    return { definition, tableId, columns, same, action: given };
  }
}
