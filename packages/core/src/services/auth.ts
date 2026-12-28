/** Users, sessions and machine tokens (ADR 0006). */
import { createHash, randomBytes } from 'node:crypto';
import * as z from '@web-app/zod';
import type { Adapter } from '../database/adapter.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import { SchemaError, ValidationError } from '../errors.ts';
import type { Filter } from '../records/filter.ts';
import { hashPassword, passwordMatches } from '../security/passwords.ts';
import type { Row, TableDefinition } from '../schema/types.ts';

const USERS = 'sys_users';
const SESSIONS = 'sys_sessions';
const TOKENS = 'sys_tokens';

const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const email = z.email().max(254).toLowerCase();
const password = z.string().min(8).max(1024);
const credentials = z.strictObject({ email: z.string().toLowerCase(), password });
const newUser = z.strictObject({ email, password });
const userChange = z
  .strictObject({ password: password.optional(), disabled: z.boolean().optional() })
  .refine((change) => change.password !== undefined || change.disabled !== undefined);
const newToken = z.strictObject({
  name: z.string().min(1).max(100),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
});

export interface User {
  readonly id: number;
  readonly email: string;
  readonly disabled: boolean;
}

export interface Principal {
  readonly userId: number;
  /** Set for a session, which its owner can end; a machine token is revoked instead. */
  readonly sessionId?: number;
}

/** A token is shown once: only its digest is stored. */
export interface Issued {
  readonly token: string;
  readonly expiresAt: string | null;
}

export interface Auth {
  /** `input` is checked here. Undefined whatever the reason, so none is revealed. */
  signIn(input: unknown): Promise<Issued | undefined>;
  resolve(token: string): Promise<Principal | undefined>;
  signOut(sessionId: number): Promise<void>;
  user(id: number): Promise<User | undefined>;
  createUser(input: unknown): Promise<number>;
  updateUser(id: number, input: unknown): Promise<void>;
  createToken(userId: number, input: unknown): Promise<Issued & { readonly id: number }>;
  revokeToken(id: number): Promise<void>;
}

export interface AuthOptions {
  readonly sessionDays: number;
  readonly now?: () => Date;
}

function parse<T>(schema: z.ZodType<T>, input: unknown, expected: string): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError([], `give ${expected}`);
}

const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');
const equals = (column: string, value: number | string): Filter => ({
  column,
  op: 'eq',
  value,
});
const userOf = (row: Row): User => ({
  id: Number(row['id']),
  email: String(row['email']),
  disabled: row['disabled'] === true,
});

export function createAuth(
  adapter: Adapter,
  definitions: DefinitionCache,
  { sessionDays, now = () => new Date() }: AuthOptions,
): Auth {
  const tableOf = async (name: string): Promise<TableDefinition> => {
    const definition = await definitions.get(name);
    if (definition === undefined) throw new SchemaError(`${name} is missing; migrate first`);
    return definition;
  };

  const findOne = async (name: string, condition: Filter): Promise<Row | undefined> => {
    const table = await tableOf(name);
    const [row] = await adapter.readRecords((reader) =>
      reader.select(table, {
        columns: table.columns.map((c) => c.name),
        condition,
        sort: [],
        limit: 1,
        offset: 0,
      }),
    );
    return row;
  };

  // Compared with when there is no user, so the answer takes as long as for a real one.
  let decoy: Promise<string> | undefined;
  const refuse = async (given: string): Promise<undefined> => {
    decoy ??= hashPassword(randomBytes(16).toString('hex'));
    await passwordMatches(given, await decoy);
    return undefined;
  };

  /**
   * Counts the attempt before the password is checked, so that guesses sent together cannot
   * all pass the limit. Answers the user when the attempt is allowed.
   */
  const countAttempt = async (address: string): Promise<Row | undefined> => {
    const users = await tableOf(USERS);
    // A lost race means another attempt was counted, so after MAX_FAILURES all are refused.
    for (let race = 0; race <= MAX_FAILURES; race += 1) {
      const user = await findOne(USERS, equals('email', address));
      if (user === undefined) return undefined;
      const until = user['locked_until'];
      if (typeof until === 'string' && new Date(until) > now()) return undefined;
      const failed = Number(user['failed_sign_ins']);
      const next = (typeof until === 'string' ? 0 : failed) + 1;
      const unchanged: Filter[] = [
        equals('id', Number(user['id'])),
        equals('failed_sign_ins', failed),
        typeof until === 'string'
          ? equals('locked_until', until)
          : { column: 'locked_until', op: 'is_null', value: true },
      ];
      const counted = await adapter.writeRecords((writer) =>
        writer.update(
          users,
          { and: unchanged },
          {
            failed_sign_ins: next,
            locked_until:
              next >= MAX_FAILURES ? new Date(now().getTime() + LOCK_MS).toISOString() : null,
          },
        ),
      );
      if (counted.length > 0) return user;
    }
    return undefined;
  };

  const issue = () => randomBytes(32).toString('base64url');

  return {
    async signIn(input) {
      const given = parse(credentials, input, 'an email and a password');
      const user = await countAttempt(given.email);
      if (user === undefined) return refuse(given.password);
      const matches = await passwordMatches(given.password, String(user['password_hash']));
      if (!matches || user['disabled'] === true) return undefined;

      const id = Number(user['id']);
      const token = issue();
      const expiresAt = new Date(now().getTime() + sessionDays * DAY_MS).toISOString();
      const users = await tableOf(USERS);
      const sessions = await tableOf(SESSIONS);
      await adapter.writeRecords(async (writer) => {
        await writer.update(users, equals('id', id), { failed_sign_ins: 0, locked_until: null });
        const expired: Filter = { column: 'expires_at', op: 'lte', value: now().toISOString() };
        await writer.delete(sessions, { and: [equals('user_id', id), expired] });
        await writer.insert(sessions, {
          user_id: id,
          token_digest: digestOf(token),
          expires_at: expiresAt,
        });
      });
      return { token, expiresAt };
    },

    async resolve(token) {
      const digest = equals('token_digest', digestOf(token));
      const session = await findOne(SESSIONS, digest);
      const found = session ?? (await findOne(TOKENS, digest));
      if (found === undefined) return undefined;
      const until = found['expires_at'];
      if (typeof until === 'string' && new Date(until) <= now()) return undefined;
      const userId = Number(found['user_id']);
      const user = await findOne(USERS, equals('id', userId));
      if (user === undefined || user['disabled'] === true) return undefined;
      return { userId, ...(session === undefined ? {} : { sessionId: Number(session['id']) }) };
    },

    async signOut(sessionId) {
      const sessions = await tableOf(SESSIONS);
      await adapter.writeRecords((writer) => writer.delete(sessions, equals('id', sessionId)));
    },

    async user(id) {
      const row = await findOne(USERS, equals('id', id));
      return row === undefined ? undefined : userOf(row);
    },

    async createUser(input) {
      const given = parse(newUser, input, 'an email and a password of 8 to 1024 characters');
      const users = await tableOf(USERS);
      const hash = await hashPassword(given.password);
      return adapter.writeRecords((writer) =>
        writer.insert(users, {
          email: given.email,
          password_hash: hash,
          disabled: false,
          failed_sign_ins: 0,
        }),
      );
    },

    async updateUser(id, input) {
      const given = parse(userChange, input, 'a password of 8 to 1024 characters, or disabled');
      const [users, sessions, tokens] = await Promise.all([USERS, SESSIONS, TOKENS].map(tableOf));
      if (users === undefined || sessions === undefined || tokens === undefined) return;
      const values = {
        ...(given.disabled === undefined ? {} : { disabled: given.disabled }),
        ...(given.password === undefined
          ? {}
          : { password_hash: await hashPassword(given.password) }),
      };
      await adapter.writeRecords(async (writer) => {
        const changed = await writer.update(users, equals('id', id), values);
        if (changed.length === 0) throw new SchemaError('no user with that id', 'not_found');
        if (given.password !== undefined || given.disabled === true) {
          await writer.delete(sessions, equals('user_id', id));
        }
        if (given.disabled === true) await writer.delete(tokens, equals('user_id', id));
      });
    },

    async createToken(userId, input) {
      const given = parse(newToken, input, 'a name and, if wanted, expiresAt');
      if ((await findOne(USERS, equals('id', userId))) === undefined) {
        throw new SchemaError('no user with that id', 'not_found');
      }
      const tokens = await tableOf(TOKENS);
      const token = issue();
      const expiresAt = given.expiresAt ?? null;
      const id = await adapter.writeRecords((writer) =>
        writer.insert(tokens, {
          user_id: userId,
          name: given.name,
          token_digest: digestOf(token),
          expires_at: expiresAt,
        }),
      );
      return { id, token, expiresAt };
    },

    async revokeToken(id) {
      const tokens = await tableOf(TOKENS);
      const removed = await adapter.writeRecords((writer) =>
        writer.delete(tokens, equals('id', id)),
      );
      if (removed.length === 0) throw new SchemaError('no token with that id', 'not_found');
    },
  };
}
