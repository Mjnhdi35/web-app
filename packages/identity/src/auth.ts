/** Signing in and out, and who a token belongs to (ADR 0006). */
import { randomBytes } from 'node:crypto';
import {
  sysRole,
  sysSession,
  sysApiToken,
  sysSignInAttempt,
  sysUser,
  z,
  type SysSession,
  type SysSignInAttempt,
  type SysUser,
} from '@web-app/validation';
import {
  AdapterError,
  equals,
  type Filter,
  parse,
  type Row,
  SchemaError,
  type TableDefinition,
} from '@web-app/model';
import type { Adapter } from '@web-app/database';
import {
  ATTEMPTS,
  type DefinitionCache,
  findOne,
  ownColumns,
  ROLES,
  SESSIONS,
  tableOf,
  TOKENS,
  USERS,
} from '@web-app/metadata';
import type { Caller, Principal } from '@web-app/access';
import { digestOf, type Issued, newToken, password } from './identity.ts';
import { networkOf } from './network.ts';
import { hashPassword, passwordMatches } from './passwords.ts';

const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const credentials = z.strictObject({ email: z.string().toLowerCase(), password });

export interface User {
  readonly id: number;
  readonly email: string;
  readonly is_disabled: boolean;
  readonly is_administrator: boolean;
  /** The fields a developer added; absent while there are none. */
  readonly fields?: Row;
}

export interface AuthOptions {
  readonly sessionDays: number;
  readonly now?: () => Date;
}

export interface AuthDependencies {
  readonly adapter: Adapter;
  readonly definitions: DefinitionCache;
  readonly authOptions: AuthOptions;
}

export class AuthService {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;
  readonly #sessionDays: number;
  readonly #now: () => Date;
  // Compared with when there is no user, so the answer takes as long as for a real one.
  #decoy: Promise<string> | undefined;

  constructor({ adapter, definitions, authOptions }: AuthDependencies) {
    this.#adapter = adapter;
    this.#definitions = definitions;
    this.#sessionDays = authOptions.sessionDays;
    this.#now = authOptions.now ?? (() => new Date());
  }

  /**
   * `input` is checked here; `address` is where the caller comes from. Undefined whatever the
   * reason, so none is revealed.
   */
  async signIn(input: unknown, address: string): Promise<Issued | undefined> {
    const given = parse(credentials, input, 'an email and a password');
    const network = networkOf(address);
    const user = await this.#countAttempt(given.email, network);
    if (user === undefined) return this.#refuse(given.password);
    const matches = await passwordMatches(given.password, user.password_hash);
    if (!matches || user.is_disabled) return undefined;

    const { id } = user;
    const token = newToken();
    const now = this.#now();
    const expiresAt = new Date(now.getTime() + this.#sessionDays * DAY_MS).toISOString();
    const users = await this.#tableOf(USERS);
    const sessions = await this.#tableOf(SESSIONS);
    const attempts = await this.#tableOf(ATTEMPTS);
    // The password or the user may have changed while the password was being compared.
    const asCompared: Filter = {
      and: [
        equals('id', id),
        equals('password_hash', user.password_hash),
        equals('is_disabled', false),
      ],
    };
    const opened = await this.#adapter.writeRecords(async (writer) => {
      // Writes what is there already, which holds the user until the session exists.
      const same = await writer.update(users, asCompared, {
        is_disabled: false,
      } satisfies Partial<SysUser>);
      if (same.length === 0) return false;
      const expired: Filter = { column: 'expires_at', op: 'lte', value: now.toISOString() };
      await writer.delete(sessions, { and: [equals('user_id', id), expired] });
      await writer.delete(attempts, { and: [equals('user_id', id), equals('address', network)] });
      await writer.insert(sessions, {
        user_id: id,
        token_digest: digestOf(token),
        expires_at: expiresAt,
      } satisfies Omit<SysSession, 'id'>);
      return true;
    });
    return opened ? { token, expiresAt } : undefined;
  }

  /** Whose session or machine token this is; undefined when it opens nothing. */
  async authenticate(token: string): Promise<Principal | undefined> {
    const digest = equals('token_digest', digestOf(token));
    const session = await this.#findOne(SESSIONS, digest);
    const row = session ?? (await this.#findOne(TOKENS, digest));
    if (row === undefined) return undefined;
    const found = session === undefined ? sysApiToken.parse(row) : sysSession.parse(row);
    const until = found.expires_at;
    if (typeof until === 'string' && new Date(until) <= this.#now()) return undefined;
    const userId = found.user_id;
    const user = await this.#findUser(equals('id', userId));
    if (user === undefined || user.is_disabled) return undefined;
    // A machine token never carries it: a long-lived secret would hold every right.
    if (session === undefined) return { userId };
    const administrates = await this.#administrates(user);
    return {
      userId,
      sessionId: found.id,
      ...(administrates ? { administrator: true as const } : {}),
    };
  }

  async #administrates({ role_id: roleId }: SysUser): Promise<boolean> {
    if (typeof roleId !== 'number') return false;
    const role = await this.#findOne(ROLES, equals('id', roleId));
    return role !== undefined && sysRole.parse(role).is_administrator;
  }

  async #findUser(condition: Filter): Promise<SysUser | undefined> {
    const row = await this.#findOne(USERS, condition);
    return row === undefined ? undefined : sysUser.parse(row);
  }

  async signOut(caller: Caller): Promise<void> {
    const sessionId = typeof caller === 'string' ? undefined : caller.sessionId;
    if (sessionId === undefined) throw new SchemaError('only a session can sign out');
    const sessions = await this.#tableOf(SESSIONS);
    await this.#adapter.writeRecords((writer) => writer.delete(sessions, equals('id', sessionId)));
  }

  async me(caller: Caller): Promise<User> {
    const row =
      typeof caller === 'string' ? undefined : await this.#findUser(equals('id', caller.userId));
    if (row === undefined) throw new SchemaError('the administrator is no user', 'not_found');
    const own = ownColumns(await this.#tableOf(USERS));
    return {
      id: row.id,
      email: row.email,
      is_disabled: row.is_disabled,
      // From the role, so a machine token also sees what its user is.
      is_administrator: await this.#administrates(row),
      ...(own.length === 0
        ? {}
        : { fields: Object.fromEntries(own.map((c) => [c.name, row[c.name]])) }),
    };
  }

  #tableOf(name: string): Promise<TableDefinition> {
    return tableOf(this.#definitions, name);
  }

  async #findOne(name: string, condition: Filter): Promise<Row | undefined> {
    return findOne(this.#adapter, await this.#tableOf(name), condition);
  }

  async #refuse(given: string): Promise<undefined> {
    this.#decoy ??= hashPassword(randomBytes(16).toString('hex'));
    await passwordMatches(given, await this.#decoy);
    return undefined;
  }

  /**
   * Counts the attempt before the password is checked, so that guesses sent together cannot
   * all pass the limit. Answers the user when the attempt is allowed. Counted for the address
   * too, so that a stranger locks out only themselves.
   */
  async #countAttempt(email: string, address: string): Promise<SysUser | undefined> {
    const user = await this.#findUser(equals('email', email));
    if (user === undefined) return undefined;
    // A lost race means another attempt was counted, so after MAX_FAILURES all are refused.
    for (let race = 0; race <= MAX_FAILURES; race += 1) {
      const allowed = await this.#tryToCount(user.id, address);
      if (allowed !== undefined) return allowed ? user : undefined;
    }
    return undefined;
  }

  /** Whether one more attempt is allowed; undefined when another one was counted meanwhile. */
  async #tryToCount(userId: number, address: string): Promise<boolean | undefined> {
    const attempts = await this.#tableOf(ATTEMPTS);
    const now = this.#now();
    const until = new Date(now.getTime() + LOCK_MS).toISOString();
    const row = await this.#findOne(ATTEMPTS, {
      and: [equals('user_id', userId), equals('address', address)],
    });
    if (row === undefined)
      return this.#firstAttempt({ user_id: userId, address, failures: 1, until });
    const before = sysSignInAttempt.parse(row);
    const over = new Date(before.until) <= now;
    if (!over && before.failures >= MAX_FAILURES) return false;
    const unchanged = [
      equals('id', before.id),
      equals('failures', before.failures),
      equals('until', before.until),
    ];
    const counted = await this.#adapter.writeRecords((writer) =>
      writer.update(
        attempts,
        { and: unchanged },
        { failures: over ? 1 : before.failures + 1, until },
      ),
    );
    return counted.length > 0 ? true : undefined;
  }

  async #firstAttempt(attempt: Omit<SysSignInAttempt, 'id'>): Promise<true | undefined> {
    const attempts = await this.#tableOf(ATTEMPTS);
    try {
      await this.#adapter.writeRecords(async (writer) => {
        // What is over says where somebody was and serves nothing any more.
        await writer.delete(attempts, {
          column: 'until',
          op: 'lte',
          value: this.#now().toISOString(),
        });
        await writer.insert(attempts, attempt);
      });
      return true;
    } catch (error) {
      if (error instanceof AdapterError && error.kind === 'duplicate_value') return undefined;
      throw error;
    }
  }
}
