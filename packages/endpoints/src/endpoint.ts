/** Endpoints defined at run time (ADR 0014). */
import {
  endpointMethods,
  sysEndpointMethod,
  z,
  type SysEndpoint,
  type SysEndpointField,
  type SysEndpointMethod,
  type SysEndpointRole,
} from '@web-app/validation';
import {
  type ColumnModel,
  equals,
  type Filter,
  parse,
  type Row,
  SchemaError,
  storedFilter,
  type TableDefinition,
  ValidationError,
} from '@web-app/model';
import type { Adapter, RecordId, SchemaReader } from '@web-app/database';
import {
  changedNow,
  createdNow,
  ENDPOINT_FIELDS,
  ENDPOINT_METHODS,
  ENDPOINT_ROLES,
  ENDPOINTS,
  ID_FIELD,
  ROLES,
  tableOf,
  TABLES,
  USERS,
} from '@web-app/metadata';
import {
  type Access,
  type Action,
  anonymous,
  byColumnId,
  type Caller,
  checkedFilter,
  columnsIn,
  columnsOf,
  forUser,
  isAdministrator,
  requireAdministrator,
} from '@web-app/access';
import { type ModelDependencies, type ModelService, type Page, Registry } from '@web-app/records';

export { endpointMethods };
export type EndpointMethod = (typeof endpointMethods)[number];

const actionOf: Readonly<Record<EndpointMethod, Action>> = {
  get: 'read',
  post: 'create',
  patch: 'update',
  delete: 'delete',
};

/** Without a token nothing that exists is changed or removed. */
const publicMethods = new Set<EndpointMethod>(['get', 'post']);

const newEndpoint = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/),
  table: z.string(),
  description: z.string().max(1000).optional(),
});
const newMethod = z.strictObject({
  is_public: z.boolean(),
  roles: z.array(z.int()).max(100).optional(),
  fields: z.array(z.string()).max(1000).optional(),
  filter: z.unknown().optional(),
});
const methodName = z.enum(endpointMethods);

/** One method as a caller may use it. */
export interface Published {
  readonly method: EndpointMethod;
  readonly is_public: boolean;
  /** `id` and the listed fields. */
  readonly columns: readonly ColumnModel[];
}

export interface PublishedEndpoint {
  readonly name: string;
  readonly description?: string;
  readonly methods: readonly Published[];
}

/** What one request to an endpoint may do, decided before its body is read. */
export interface Call {
  /** `limit` and `offset`, checked here. */
  list(query: unknown): Promise<Page>;
  get(id: RecordId): Promise<Row>;
  /** With the same `key`, what is sent again within a day is created once. */
  create(record: unknown, key?: unknown): Promise<RecordId>;
  update(id: RecordId, values: unknown): Promise<void>;
  delete(id: RecordId): Promise<void>;
}

interface Method {
  readonly id: number;
  readonly method: EndpointMethod;
  readonly is_public: boolean;
  readonly filter: unknown;
}

const methodOf = (row: Row): Method => {
  const { id, method, is_public, filter } = sysEndpointMethod.parse(row);
  return { id, method, is_public, filter: filter ?? null };
};

const missingRecord = () => new SchemaError('no record with that id', 'not_found');

async function listedFields(reader: SchemaReader, methodId: number): Promise<Set<number>> {
  const rows = await reader.find(ENDPOINT_FIELDS, { endpoint_method_id: methodId });
  return new Set(rows.map((row) => Number(row['field_id'])));
}

async function roleOf(reader: SchemaReader, caller: Caller): Promise<number | undefined> {
  if (typeof caller === 'string') return undefined;
  const [user] = await reader.find(USERS, { id: caller.userId });
  const role = user?.['role_id'];
  return typeof role === 'number' ? role : undefined;
}

/** A method with all that a call needs to know, as it was at one moment. */
interface Reach {
  readonly table: string;
  readonly method: Method;
  readonly columns: readonly Row[];
  /** The ids of the fields it lists. */
  readonly listed: ReadonlySet<number>;
}

/** Whether the method lets the caller through. */
async function allows(reader: SchemaReader, method: Method, caller: Caller): Promise<boolean> {
  if (method.is_public) return true;
  if (isAdministrator(caller)) return true;
  const role = await roleOf(reader, caller);
  if (role === undefined) return false;
  const found = await reader.find(ENDPOINT_ROLES, {
    endpoint_method_id: method.id,
    role_id: role,
  });
  return found.length > 0;
}

export interface EndpointDependencies extends ModelDependencies {
  readonly registry?: Registry;
}

const refuse = (message: string) => new ValidationError([], message);

interface MethodAsked {
  readonly method: EndpointMethod;
  readonly isPublic: boolean;
  readonly roles: readonly number[];
  readonly fields: readonly string[];
  readonly filter: unknown;
}

/** Checks all that needs no look at the database. */
function methodAsked(name: string, input: unknown): MethodAsked {
  const method = parse(methodName, name, `one of ${endpointMethods.join(', ')}`);
  const given = parse(newMethod, input, 'is_public and, if wanted, roles, fields and filter');
  const roles = [...new Set(given.roles ?? [])];
  if (given.is_public) {
    if (!publicMethods.has(method)) throw refuse('only get and post may be public');
    if (roles.length > 0) throw refuse('a public method lists no roles');
    if (JSON.stringify(given.filter ?? null).includes('"$user"')) {
      throw refuse('a public filter cannot use $user: there is no caller');
    }
  }
  const fields = [...new Set(given.fields ?? [])];
  if (method === 'delete' && fields.length > 0) throw refuse('delete takes no fields');
  if (method !== 'delete' && fields.length === 0) throw refuse(`${method} needs fields`);
  return { method, isPublic: given.is_public, roles, fields, filter: given.filter };
}

export class EndpointService {
  readonly #dependencies: ModelDependencies;
  readonly #registry: Registry;
  readonly #adapter: Adapter;

  constructor({
    adapter,
    definitions,
    access,
    hooks = {},
    registry = new Registry(),
  }: EndpointDependencies) {
    this.#adapter = adapter;
    this.#dependencies = { adapter, definitions, access, hooks: registry.writeHooks(hooks) };
    this.#registry = registry;
  }

  /** The inputs are checked here, so they may come straight from a request. */
  async create(caller: Caller, input: unknown): Promise<number> {
    requireAdministrator(caller);
    const given = parse(newEndpoint, input, 'a name (a-z, 0-9, _ and -) and a table');
    if (given.table.startsWith('sys_')) {
      throw new SchemaError(`${given.table}: system tables take no endpoint`);
    }
    const [table] = await this.#find(TABLES, { name: given.table });
    if (table === undefined) {
      throw new SchemaError(`${given.table}: no table with that name`, 'not_found');
    }
    const endpoints = await this.#tableOf(ENDPOINTS);
    return this.#adapter.writeRecords((writer) =>
      writer.insert(endpoints, {
        name: given.name,
        table_id: Number(table['id']),
        description: given.description ?? null,
        ...createdNow(),
      } satisfies Omit<SysEndpoint, 'id'>),
    );
  }

  async delete(caller: Caller, name: string): Promise<void> {
    requireAdministrator(caller);
    const endpoints = await this.#tableOf(ENDPOINTS);
    const removed = await this.#adapter.writeRecords((writer) =>
      writer.delete(endpoints, equals('name', name)),
    );
    if (removed.length === 0) throw new SchemaError('no endpoint with that name', 'not_found');
  }

  /** Replaces the method whole, its roles and fields included. */
  async setMethod(caller: Caller, name: string, method: string, input: unknown): Promise<void> {
    requireAdministrator(caller);
    const wanted = methodAsked(method, input);
    const { endpoint, table } = await this.#endpoint(name);
    const { fieldIds, filter } = await this.#columnsAsked(table, wanted);
    for (const role of wanted.roles) {
      const found = await this.#find(ROLES, { id: role });
      if (found.length === 0) throw refuse(`no role with id ${String(role)}`);
    }
    const methods = await this.#tableOf(ENDPOINT_METHODS);
    const methodFields = await this.#tableOf(ENDPOINT_FIELDS);
    const methodRoles = await this.#tableOf(ENDPOINT_ROLES);
    const endpoints = await this.#tableOf(ENDPOINTS);
    await this.#adapter.writeRecords(async (writer) => {
      await writer.delete(methods, this.#one(endpoint, wanted.method));
      const id = await writer.insert(methods, {
        endpoint_id: endpoint,
        method: wanted.method,
        is_public: wanted.isPublic,
        filter,
      } satisfies Omit<SysEndpointMethod, 'id'>);
      // The id is always readable, so it needs no record.
      for (const field of fieldIds.filter((field) => field !== ID_FIELD)) {
        await writer.insert(methodFields, {
          endpoint_method_id: id,
          field_id: field,
        } satisfies Omit<SysEndpointField, 'id'>);
      }
      for (const role of wanted.roles) {
        await writer.insert(methodRoles, {
          endpoint_method_id: id,
          role_id: role,
        } satisfies Omit<SysEndpointRole, 'id'>);
      }
      await writer.update(endpoints, equals('id', endpoint), changedNow());
    });
  }

  /** The fields and the filter of a method, with columns by id. */
  async #columnsAsked(
    table: string,
    { method, fields, filter }: MethodAsked,
  ): Promise<{ fieldIds: number[]; filter: unknown }> {
    const definition = await this.#tableOf(table);
    const { columns } = await columnsOf(this.#adapter, table);
    const idOf = (field: unknown) => columns.find((c) => c['name'] === field)?.['id'];
    const fieldIds = fields.map((field) => {
      const id = idOf(field);
      if (id === undefined) throw refuse(`${table}: no field ${field}`);
      return Number(id);
    });
    if (method === 'post') {
      const unfillable = definition.columns.find(
        (c) => !c.identity && !c.is_nullable && c.default === null && !fields.includes(c.name),
      );
      if (unfillable !== undefined) {
        throw refuse(`post must list ${unfillable.name}: it is required`);
      }
    }
    if (filter === undefined || filter === null) return { fieldIds, filter: null };
    checkedFilter(definition, filter);
    return { fieldIds, filter: byColumnId(filter, idOf) };
  }

  async removeMethod(caller: Caller, name: string, method: string): Promise<void> {
    requireAdministrator(caller);
    const wanted = parse(methodName, method, `one of ${endpointMethods.join(', ')}`);
    const { endpoint } = await this.#endpoint(name);
    const methods = await this.#tableOf(ENDPOINT_METHODS);
    const endpoints = await this.#tableOf(ENDPOINTS);
    const removed = await this.#adapter.writeRecords(async (writer) => {
      const ids = await writer.delete(methods, this.#one(endpoint, wanted));
      if (ids.length > 0) await writer.update(endpoints, equals('id', endpoint), changedNow());
      return ids;
    });
    if (removed.length === 0) throw new SchemaError('the endpoint lacks that method', 'not_found');
  }

  /**
   * What the caller may do, or `undefined` for an anonymous one who is not let through: it
   * is told the same whether the endpoint exists or not.
   */
  async resolve(name: string, method: EndpointMethod, caller: Caller): Promise<Call | undefined> {
    const found = await this.#adapter.readSchema(async (reader) => {
      const [endpoint] = await reader.find(ENDPOINTS, { name });
      if (endpoint === undefined) return undefined;
      const [row] = await reader.find(ENDPOINT_METHODS, {
        endpoint_id: Number(endpoint['id']),
        method,
      });
      if (row === undefined) return undefined;
      const own = methodOf(row);
      if (!(await allows(reader, own, caller))) return { allowed: false as const };
      const tableId = Number(endpoint['table_id']);
      const [table] = await reader.find(TABLES, { id: tableId });
      const columns = await columnsIn(reader, tableId);
      const listed = await listedFields(reader, own.id);
      return {
        allowed: true as const,
        reach: { method: own, table: String(table?.['name']), columns, listed },
      };
    });
    if (found === undefined || !found.allowed) {
      if (caller === anonymous) return undefined;
      if (found === undefined) {
        throw new SchemaError('no such endpoint or method', 'not_found');
      }
      throw new SchemaError('your role may not call this', 'forbidden');
    }
    return this.#call(found.reach, caller);
  }

  /** The endpoints the caller may call, with what each method reaches. */
  async published(caller: Caller): Promise<PublishedEndpoint[]> {
    const endpoints = await this.#find(ENDPOINTS, {});
    const result: PublishedEndpoint[] = [];
    for (const endpoint of endpoints) {
      const [table] = await this.#find(TABLES, { id: Number(endpoint['table_id']) });
      const name = String(table?.['name']);
      const definition = await this.#tableOf(name);
      const { columns } = await columnsOf(this.#adapter, name);
      const methods = await this.#adapter.readSchema(async (reader) => {
        const own: Published[] = [];
        const rows = await reader.find(ENDPOINT_METHODS, { endpoint_id: Number(endpoint['id']) });
        for (const row of rows) {
          const method = methodOf(row);
          if (!(await allows(reader, method, caller))) continue;
          const listed = await listedFields(reader, method.id);
          const shown = new Set(
            columns.filter((c) => listed.has(Number(c['id']))).map((c) => c['name']),
          );
          own.push({
            method: method.method,
            is_public: method.is_public,
            columns: definition.columns.filter((c) => c.identity || shown.has(c.name)),
          });
        }
        return own;
      });
      if (methods.length === 0) continue;
      const text = endpoint['description'];
      result.push({
        name: String(endpoint['name']),
        ...(typeof text === 'string' ? { description: text } : {}),
        methods,
      });
    }
    return result;
  }

  #call({ table, method, columns, listed }: Reach, caller: Caller): Call {
    const fields = new Set(
      columns.filter((c) => listed.has(Number(c['id']))).map((c) => String(c['name'])),
    );
    const names = new Map(columns.map((c) => [c['id'], String(c['name'])]));
    const nameOf = (id: number): string => {
      const name = names.get(id);
      if (name === undefined) throw new Error(`${table}: a filter names a missing column`);
      return name;
    };
    let filter: Filter | undefined;
    if (method.filter !== null) {
      let stored: unknown = method.filter;
      if (JSON.stringify(stored).includes('"$user"')) {
        if (typeof caller === 'string') {
          throw new SchemaError('this method needs a signed-in user', 'forbidden');
        }
        stored = forUser(stored, caller.userId);
      }
      filter = storedFilter(nameOf).parse(stored);
    }
    // The endpoint is the whole grant: one action on one table, and nothing else.
    const access: Access = (definition, action) => {
      if (definition.name !== table || action !== actionOf[method.method]) {
        return Promise.reject(
          new SchemaError(`${definition.name}: the endpoint does not reach it`, 'forbidden'),
        );
      }
      return Promise.resolve({ filter, fields });
    };
    const Model = this.#registry.classFor(table);
    const model: ModelService = new Model({
      ...this.#dependencies,
      access: { for: () => access },
      table,
    });
    return {
      list: (query) => model.page(caller, query),
      get: (id) => model.get(caller, id),
      create: async (record, key) => {
        const [id] = await model.create(caller, [record], key);
        if (id === undefined) throw new Error(`${table}: no id for the new record`);
        return id;
      },
      update: async (id, values) => {
        const changed = await model.update(caller, { ids: [id] }, values);
        if (changed.length === 0) throw missingRecord();
      },
      delete: async (id) => {
        const removed = await model.delete(caller, { ids: [id] });
        if (removed.length === 0) throw missingRecord();
      },
    };
  }

  #one(endpoint: number, method: EndpointMethod): Filter {
    return { and: [equals('endpoint_id', endpoint), equals('method', method)] };
  }

  async #endpoint(name: string): Promise<{ endpoint: number; table: string }> {
    const [endpoint] = await this.#find(ENDPOINTS, { name });
    if (endpoint === undefined) throw new SchemaError('no endpoint with that name', 'not_found');
    const [table] = await this.#find(TABLES, { id: Number(endpoint['table_id']) });
    return { endpoint: Number(endpoint['id']), table: String(table?.['name']) };
  }

  #find(table: string, where: Readonly<Record<string, string | number>>): Promise<Row[]> {
    return this.#adapter.readSchema((reader) => reader.find(table, where));
  }

  #tableOf(name: string): Promise<TableDefinition> {
    return tableOf(this.#dependencies.definitions, name);
  }
}
