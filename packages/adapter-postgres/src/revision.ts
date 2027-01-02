import { META } from '@web-app/metadata';
import type { Knex } from 'knex';
import { toAdapterError } from './errors.ts';

export async function readRevision(db: Knex): Promise<number> {
  let row: unknown;
  try {
    row = await db(META).first('revision');
  } catch (error) {
    throw toAdapterError(error);
  }
  if (typeof row !== 'object' || row === null || !('revision' in row)) {
    throw new Error(`${META} is empty; migrate first`);
  }
  return Number(row.revision);
}

export async function raiseRevision(db: Knex): Promise<void> {
  try {
    await db(META).increment('revision', 1);
  } catch (error) {
    throw toAdapterError(error);
  }
}
