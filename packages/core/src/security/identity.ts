/** What signing in and managing users both need. */
import { createHash, randomBytes } from 'node:crypto';
import * as z from '@web-app/zod';
import type { Adapter } from '../database/adapter.ts';
import type { DefinitionCache } from '../schema/cache.ts';
import { SchemaError, ValidationError } from '../errors.ts';
import type { Filter } from '../records/filter.ts';
import type { Row, TableDefinition } from '../schema/types.ts';

export const USERS = 'sys_users';
export const SESSIONS = 'sys_sessions';
export const TOKENS = 'sys_tokens';

export const email = z.email().max(254).toLowerCase();
export const password = z.string().min(8).max(1024);

/** A token is shown once: only its digest is stored. */
export interface Issued {
  readonly token: string;
  readonly expiresAt: string | null;
}

export function parse<T>(schema: z.ZodType<T>, input: unknown, expected: string): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError([], `give ${expected}`);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');
export const equals = (column: string, value: number | string): Filter => ({
  column,
  op: 'eq',
  value,
});

/** The columns a developer added to a system table. */
export const ownColumns = (table: TableDefinition) =>
  table.columns.filter((c) => !c.identity && c.system !== true);

export async function tableOf(
  definitions: DefinitionCache,
  name: string,
): Promise<TableDefinition> {
  const definition = await definitions.get(name);
  if (definition === undefined) throw new SchemaError(`${name} is missing; migrate first`);
  return definition;
}

export async function findOne(
  adapter: Adapter,
  table: TableDefinition,
  condition: Filter,
): Promise<Row | undefined> {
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
}
