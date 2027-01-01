import { permissionActions } from '@web-app/validation';
/** What a caller may do with a table (ADR 0011). */
import type { TableDefinition } from '../model/definition.ts';
import { SchemaError } from '../model/errors.ts';
import type { Filter } from '../model/filter.ts';

export { permissionActions as actions };
export type Action = (typeof permissionActions)[number];

export interface Grant {
  /** The records reached; all when undefined. */
  readonly filter: Filter | undefined;
  /** The names of the columns reached besides `id`; all when undefined. */
  readonly fields: ReadonlySet<string> | undefined;
}

/** Rejects with a `forbidden` error when the action is not granted. */
export type Access = (table: TableDefinition, action: Action) => Promise<Grant>;

/** The administrator's access. */
export const everything: Access = () => Promise.resolve({ filter: undefined, fields: undefined });

/** The table without the columns the grant leaves out. */
export function narrowed(table: TableDefinition, { fields }: Grant): TableDefinition {
  if (fields === undefined) return table;
  return { ...table, columns: table.columns.filter((c) => c.name === 'id' || fields.has(c.name)) };
}

/** The holder of the token from the environment, who is no user. */
export const administrator = 'administrator';

/** A request without a token. It has no right of its own: only a public endpoint lets it in. */
export const anonymous = 'anonymous';

export interface Principal {
  readonly userId: number;
  /** Set for a session, which its owner can end; a machine token is revoked instead. */
  readonly sessionId?: number;
  /** Set only for a session of a user whose role says so (ADR 0020). */
  readonly administrator?: true;
}

export type Caller = typeof administrator | typeof anonymous | Principal;

/** The environment token, or a signed-in administrator. */
export function isAdministrator(caller: Caller): boolean {
  return caller === administrator || (typeof caller !== 'string' && caller.administrator === true);
}

export function requireAdministrator(caller: Caller): void {
  if (!isAdministrator(caller)) {
    throw new SchemaError('only the administrator may do this', 'forbidden');
  }
}
