/** Every kind of change. A new kind is a file of its own and one line here. */
import type { Draft } from '../draft.ts';
import type { Site } from '../site.ts';
import { addColumn } from './add-column.ts';
import { addConstraint } from './add-constraint.ts';
import { addIndex } from './add-index.ts';
import { addManyToMany } from './add-many-to-many.ts';
import { addRelation } from './add-relation.ts';
import { alterColumn } from './alter-column.ts';
import { createTable } from './create-table.ts';
import { deleteColumn } from './delete-column.ts';
import { deleteTable } from './delete-table.ts';
import { describe } from './describe.ts';
import { dropConstraint } from './drop-constraint.ts';
import { dropIndex } from './drop-index.ts';
import type { ChangeKind, ChangeOf, Kind, Verdict } from './kind.ts';
import { renameColumn } from './rename-column.ts';
import { renameTable } from './rename-table.ts';

const kinds: { readonly [K in ChangeKind]: Kind<K> } = {
  create_table: createTable,
  rename_table: renameTable,
  delete_table: deleteTable,
  add_column: addColumn,
  describe,
  rename_column: renameColumn,
  delete_column: deleteColumn,
  alter_column: alterColumn,
  add_constraint: addConstraint,
  drop_constraint: dropConstraint,
  add_index: addIndex,
  drop_index: dropIndex,
  add_relation: addRelation,
  add_many_to_many: addManyToMany,
};

/** A change of the kind `K`, written so that the compiler ties it to its entry in the table. */
type Tied<K extends ChangeKind> = { [P in K]: { readonly kind: P } & ChangeOf<P> }[K];

export function planChange<K extends ChangeKind>(draft: Draft, change: Tied<K>): Promise<Verdict> {
  return kinds[change.kind].plan(draft, change);
}

/** Returns the ids of the tables whose definition changed. */
export function applyChange<K extends ChangeKind>(
  site: Site,
  change: Tied<K>,
): Promise<readonly number[]> {
  return kinds[change.kind].apply(site, change);
}
