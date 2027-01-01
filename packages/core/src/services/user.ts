/** The model of the users: what the administrator does with them and their tokens (ADR 0006). */
import { z, type SysApiToken, type SysUser } from '@web-app/validation';
import { changedNow, createdNow } from '../schema/system-records.ts';
import type { Adapter } from '../database/adapter.ts';
import { ModelService, type ModelDependencies } from '../records/model.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import { SchemaError, ValidationError } from '../errors.ts';
import { problems } from '../records/write.ts';
import { requireAdministrator, type Caller } from '../security/access.ts';
import {
  digestOf,
  email,
  equals,
  findOne,
  newToken,
  ownColumns,
  parse,
  password,
  SESSIONS,
  tableOf,
  TOKENS,
  USERS,
  type Issued,
} from '../security/identity.ts';
import { hashPassword } from '../security/passwords.ts';
import type { Row, TableDefinition } from '../schema/types.ts';

// Apart from the rest, so that no name of a developer collides with one of ours.
const fields = z.record(z.string(), z.unknown()).optional();
const newUser = z.strictObject({ email, password, fields });
const userChange = z
  .strictObject({ password: password.optional(), is_disabled: z.boolean().optional(), fields })
  .refine(
    (change) =>
      change.password !== undefined ||
      change.is_disabled !== undefined ||
      Object.keys(change.fields ?? {}).length > 0,
  );

function checkOwn(users: TableDefinition, values: Row, partial: boolean): void {
  const own = { ...users, columns: ownColumns(users) };
  const found = problems(own, values, (field) => `fields.${field}`, { partial });
  if (found.length > 0) throw new ValidationError(found);
}
const tokenRequest = z.strictObject({
  name: z.string().min(1).max(100),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
});

export class UsersModel extends ModelService {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;

  constructor(dependencies: ModelDependencies) {
    const { adapter, definitions, access } = dependencies;
    super({ table: USERS, adapter, definitions, access });
    this.#adapter = dependencies.adapter;
    this.#definitions = dependencies.definitions;
  }

  /** The inputs are checked here, so they may come straight from a request. */
  async createUser(caller: Caller, input: unknown): Promise<number> {
    requireAdministrator(caller);
    const given = parse(newUser, input, 'an email and a password of 8 to 1024 characters');
    const users = await this.#tableOf(USERS);
    checkOwn(users, given.fields ?? {}, false);
    const hash = await hashPassword(given.password);
    return this.#adapter.writeRecords((writer) =>
      writer.insert(users, {
        ...given.fields,
        email: given.email,
        password_hash: hash,
        is_disabled: false,
        failed_sign_ins: 0,
        ...createdNow(),
      } satisfies Partial<SysUser>),
    );
  }

  async updateUser(caller: Caller, id: number, input: unknown): Promise<void> {
    requireAdministrator(caller);
    const given = parse(userChange, input, 'a password of 8 to 1024 characters, or is_disabled');
    const users = await this.#tableOf(USERS);
    const sessions = await this.#tableOf(SESSIONS);
    const tokens = await this.#tableOf(TOKENS);
    checkOwn(users, given.fields ?? {}, true);
    const values = {
      ...given.fields,
      ...(given.is_disabled === undefined ? {} : { is_disabled: given.is_disabled }),
      ...(given.password === undefined
        ? {}
        : { password_hash: await hashPassword(given.password) }),
      ...changedNow(),
    } satisfies Partial<SysUser>;
    await this.#adapter.writeRecords(async (writer) => {
      const changed = await writer.update(users, equals('id', id), values);
      if (changed.length === 0) throw new SchemaError('no user with that id', 'not_found');
      if (given.password !== undefined || given.is_disabled === true) {
        await writer.delete(sessions, equals('user_id', id));
      }
      if (given.is_disabled === true) await writer.delete(tokens, equals('user_id', id));
    });
  }

  async issueToken(
    caller: Caller,
    userId: number,
    input: unknown,
  ): Promise<Issued & { readonly id: number }> {
    requireAdministrator(caller);
    const given = parse(tokenRequest, input, 'a name and, if wanted, expiresAt');
    const users = await this.#tableOf(USERS);
    if ((await findOne(this.#adapter, users, equals('id', userId))) === undefined) {
      throw new SchemaError('no user with that id', 'not_found');
    }
    const tokens = await this.#tableOf(TOKENS);
    const token = newToken();
    const expiresAt = given.expiresAt ?? null;
    const id = await this.#adapter.writeRecords((writer) =>
      writer.insert(tokens, {
        user_id: userId,
        name: given.name,
        token_digest: digestOf(token),
        expires_at: expiresAt,
        ...createdNow(),
      } satisfies Omit<SysApiToken, 'id'>),
    );
    return { id, token, expiresAt };
  }

  async revokeToken(caller: Caller, id: number): Promise<void> {
    requireAdministrator(caller);
    const tokens = await this.#tableOf(TOKENS);
    const removed = await this.#adapter.writeRecords((writer) =>
      writer.delete(tokens, equals('id', id)),
    );
    if (removed.length === 0) throw new SchemaError('no token with that id', 'not_found');
  }

  #tableOf(name: string): Promise<TableDefinition> {
    return tableOf(this.#definitions, name);
  }
}
