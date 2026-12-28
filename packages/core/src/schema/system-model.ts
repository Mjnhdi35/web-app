import { readFile } from 'node:fs/promises';
import { parseSchema, type TableModel } from './types.ts';

/** The system tables as `bootstrap.json` at the package root describes them. */
export async function readSystemModel(): Promise<TableModel[]> {
  const file = new URL('../../bootstrap.json', import.meta.url);
  return parseSchema(JSON.parse(await readFile(file, 'utf8')));
}
