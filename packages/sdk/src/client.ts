import { check, z } from '@web-app/validation';
import { ApiError } from './errors.ts';
import * as answers from './schemas.ts';

const TIMEOUT_MS = 30_000;
/** Where the API keeps management, apart from the endpoints under `/api` (ADR 0032). */
const SYSTEM = '/system';

export interface ClientOptions {
  /** For example `http://127.0.0.1:3000`, or a path such as `/api` in a browser. */
  readonly baseUrl: string;
  readonly token?: string | (() => string | undefined);
  readonly fetch?: typeof fetch;
}

export interface PageOptions {
  readonly limit?: number;
  readonly offset?: number;
}

/** Which records a bulk write means. */
export type Target = { readonly ids: readonly answers.RecordId[] } | { readonly filter: unknown };

/**
 * `expected` holds fields of one record as they were read. The update is refused with 409,
 * naming the fields, when one of them has changed since.
 */
export type UpdateTarget = Target & { readonly expected?: Readonly<Record<string, unknown>> };

export interface GrantInput {
  readonly filter?: unknown;
  readonly fields?: readonly string[];
}

export type EndpointMethod = 'get' | 'post' | 'patch' | 'delete';

export interface MethodInput {
  /** Without a token; only `get` and `post` may be. */
  readonly is_public: boolean;
  readonly roles?: readonly number[];
  readonly fields?: readonly string[];
  readonly filter?: unknown;
}

const failure = z.object({
  error: z.object({
    message: z.string(),
    fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

// `.` and `..` survive encoding and would move the request to another path.
function segment(value: string | number): string {
  const text = String(value);
  if (text === '' || text === '.' || text === '..') {
    throw new ApiError(0, 'not a usable name in a path');
  }
  return encodeURIComponent(text);
}

// A loop, because a pattern anchored at the end takes quadratic time on a long run of slashes.
function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (url.endsWith('/', end)) end -= 1;
  return url.slice(0, end);
}

function search(options: Readonly<Record<string, number | boolean | undefined>>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

export function createClient({ baseUrl, token, fetch: send = fetch }: ClientOptions) {
  const base = withoutTrailingSlashes(baseUrl);

  async function call(method: string, path: string, body?: unknown, key?: string) {
    const given = typeof token === 'function' ? token() : token;
    const headers: Record<string, string> = {};
    if (given !== undefined) headers['authorization'] = `Bearer ${given}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (key !== undefined) headers['idempotency-key'] = key;
    let status: number;
    let text: string;
    try {
      const response = await send(`${base}${path}`, {
        method,
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      status = response.status;
      text = await response.text();
    } catch (cause) {
      throw new ApiError(0, 'no answer from the API', { cause });
    }
    let answer: unknown;
    try {
      answer = text === '' ? undefined : JSON.parse(text);
    } catch (cause) {
      throw new ApiError(status, 'unexpected answer from the API', { cause });
    }
    if (status >= 200 && status < 300) return { status, answer };
    const refused = check(failure, answer);
    if (!refused.ok) throw new ApiError(status, `HTTP ${String(status)}`);
    const { message, fields } = refused.value.error;
    throw new ApiError(status, message, fields === undefined ? {} : { fields });
  }

  async function read<T>(
    schema: z.ZodType<T>,
    method: string,
    path: string,
    body?: unknown,
    key?: string,
  ): Promise<T> {
    const { status, answer } = await call(method, path, body, key);
    const checked = check(schema, answer);
    if (!checked.ok) throw new ApiError(status, 'unexpected answer from the API');
    return checked.value;
  }

  async function run(method: string, path: string, body?: unknown): Promise<void> {
    await call(method, path, body);
  }

  const methodPath = (name: string, method: EndpointMethod) =>
    `${SYSTEM}/endpoints/${segment(name)}/methods/${segment(method)}`;
  const data = (table: string) => `${SYSTEM}/data/${segment(table)}`;
  const grantPath = (role: number, table: string, action: string) =>
    `${SYSTEM}/roles/${segment(role)}/permissions/${segment(table)}/${segment(action)}`;

  return {
    auth: {
      signIn: (email: string, password: string) =>
        read(answers.issued, 'POST', `${SYSTEM}/auth/sign-in`, { email, password }),
      signOut: () => run('POST', `${SYSTEM}/auth/sign-out`),
      me: () => read(answers.user, 'GET', `${SYSTEM}/auth/me`),
    },
    records: {
      list: async (table: string, options: PageOptions & { readonly total?: boolean } = {}) =>
        read(answers.page, 'GET', `${data(table)}${search({ ...options })}`),
      query: async (table: string, query: Readonly<Record<string, unknown>>) =>
        read(answers.page, 'POST', `${data(table)}/query`, query),
      get: async (table: string, id: answers.RecordId) =>
        read(answers.row, 'GET', `${data(table)}/${segment(id)}`),
      /** With the same `key`, what is sent again within a day is created once. */
      create: async (table: string, records: readonly unknown[], key?: string) =>
        (await read(answers.createdIds, 'POST', data(table), { records }, key)).ids,
      update: async (table: string, target: UpdateTarget, values: unknown) =>
        (await read(answers.createdIds, 'PATCH', data(table), { ...target, values })).ids,
      remove: async (table: string, target: Target) =>
        (await read(answers.createdIds, 'DELETE', data(table), target)).ids,
    },
    schema: {
      tables: async (options: PageOptions = {}) =>
        (await read(answers.rows, 'GET', `${SYSTEM}/schema/tables${search({ ...options })}`)).data,
      table: async (name: string) =>
        read(answers.table, 'GET', `${SYSTEM}/schema/tables/${segment(name)}`),
      plan: async (changes: readonly unknown[]) =>
        read(answers.plan, 'POST', `${SYSTEM}/schema/plan`, { changes }),
      apply: (plan: answers.Plan, options: { readonly confirmDataLoss?: boolean } = {}) =>
        read(answers.applied, 'POST', `${SYSTEM}/schema/apply`, { plan, ...options }),
      changes: async (options: PageOptions = {}) =>
        (await read(answers.rows, 'GET', `${SYSTEM}/schema/changes${search({ ...options })}`)).data,
      change: async (id: number) =>
        read(answers.row, 'GET', `${SYSTEM}/schema/changes/${segment(id)}`),
    },
    users: {
      create: async (input: {
        readonly email: string;
        readonly password: string;
        readonly fields?: Readonly<Record<string, unknown>>;
      }) => (await read(answers.createdId, 'POST', `${SYSTEM}/users`, input)).id,
      update: async (
        id: number,
        input: {
          readonly password?: string;
          readonly is_disabled?: boolean;
          readonly fields?: Readonly<Record<string, unknown>>;
        },
      ) => run('PATCH', `${SYSTEM}/users/${segment(id)}`, input),
      setRole: async (id: number, roleId: number) =>
        run('PUT', `${SYSTEM}/users/${segment(id)}/role`, { roleId }),
      removeRole: async (id: number) => run('DELETE', `${SYSTEM}/users/${segment(id)}/role`),
      issueToken: async (
        id: number,
        input: { readonly name: string; readonly expiresAt?: string },
      ) => read(answers.machineToken, 'POST', `${SYSTEM}/users/${segment(id)}/tokens`, input),
      revokeToken: async (tokenId: number) => run('DELETE', `${SYSTEM}/tokens/${segment(tokenId)}`),
    },
    /** Defining endpoints, which only an administrator may. */
    endpoints: {
      create: async (input: {
        readonly name: string;
        readonly table: string;
        readonly description?: string;
      }) => (await read(answers.createdId, 'POST', `${SYSTEM}/endpoints`, input)).id,
      remove: async (name: string) => run('DELETE', `${SYSTEM}/endpoints/${segment(name)}`),
      setMethod: async (name: string, method: EndpointMethod, input: MethodInput) =>
        run('PUT', methodPath(name, method), input),
      removeMethod: async (name: string, method: EndpointMethod) =>
        run('DELETE', methodPath(name, method)),
    },
    /** Calling one endpoint; public methods need no token. */
    endpoint: (name: string) => {
      const path = () => `/api/${segment(name)}`;
      return {
        list: async (options: PageOptions = {}) =>
          (await read(answers.rows, 'GET', `${path()}${search({ ...options })}`)).data,
        get: async (id: answers.RecordId) => read(answers.row, 'GET', `${path()}/${segment(id)}`),
        create: async (record: unknown) =>
          (await read(answers.createdRecord, 'POST', path(), record)).id,
        update: async (id: answers.RecordId, values: unknown) =>
          run('PATCH', `${path()}/${segment(id)}`, values),
        remove: async (id: answers.RecordId) => run('DELETE', `${path()}/${segment(id)}`),
      };
    },
    jobs: {
      /** Gives a failed job all its attempts again. */
      retry: async (id: number) => run('POST', `${SYSTEM}/jobs/${segment(id)}/retry`),
    },
    roles: {
      create: async (input: {
        readonly name: string;
        readonly description?: string;
        readonly is_administrator?: boolean;
      }) => (await read(answers.createdId, 'POST', `${SYSTEM}/roles`, input)).id,
      remove: async (id: number) => run('DELETE', `${SYSTEM}/roles/${segment(id)}`),
      grant: async (role: number, table: string, action: string, input: GrantInput = {}) =>
        run('PUT', grantPath(role, table, action), input),
      revoke: async (role: number, table: string, action: string) =>
        run('DELETE', grantPath(role, table, action)),
    },
  };
}

export type Client = ReturnType<typeof createClient>;
