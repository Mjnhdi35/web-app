/** The fields and relations a query asks for, checked before anything is read. */
import { z } from '@web-app/validation';
import type { RelationModel } from '@web-app/model';
import {
  columnOf,
  junctionOf,
  MAX_RELATION_DEPTH,
  refuse,
  relationOf,
  type Look,
  type Readable,
} from './readable.ts';

export interface Include {
  readonly fields?: readonly string[] | undefined;
  /** The first so many for each record; all of them without one. */
  readonly limit?: number | undefined;
  readonly include?: Record<string, Include> | undefined;
}

export interface ReadNode extends Readable {
  readonly wanted: readonly string[];
  readonly branches: readonly Branch[];
}

export interface Branch {
  readonly name: string;
  readonly relation: RelationModel;
  readonly limit: number | undefined;
  /** The junction table of a many-to-many relation. */
  readonly through: Readable | undefined;
  readonly node: ReadNode;
}

export const fields = z.array(z.string()).optional();
export const include: z.ZodType<Include> = z.lazy(() =>
  z.strictObject({
    fields,
    limit: z.int().min(1).max(1000).optional(),
    include: z.record(z.string(), include).optional(),
  }),
);

/**
 * Gathers the definitions and grants of every table. All of it happens before the records are
 * read, so no other read is started inside that transaction.
 */
export async function readTree(
  { table, filter }: Readable,
  spec: Include,
  look: Look,
  depth = 0,
): Promise<ReadNode> {
  const wanted = spec.fields ?? table.columns.map((c) => c.name);
  for (const name of wanted) columnOf(table, name);
  const includes = Object.entries(spec.include ?? {});
  if (includes.length > 0 && depth >= MAX_RELATION_DEPTH) throw refuse('relations go too deep');
  const branches: Branch[] = [];
  for (const [name, child] of includes) {
    const relation = relationOf(table, name);
    if (relation.kind === 'many_to_one' && child.limit !== undefined) {
      throw refuse(`${name}: a limit is for a relation to many`);
    }
    // Following a relation shows what its column holds.
    if (relation.kind === 'many_to_one') columnOf(table, relation.column);
    const target = await look(relation.target);
    if (relation.kind === 'one_to_many') columnOf(target.table, relation.targetColumn);
    const through = relation.kind === 'many_to_many' ? await junctionOf(relation, look) : undefined;
    const node = await readTree(target, child, look, depth + 1);
    branches.push({ name, relation, limit: child.limit, through, node });
  }
  return { table, filter, wanted, branches };
}
