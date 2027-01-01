/** What a module adds to the writes of one table (ADR 0015). */
import type { Row } from '../model/definition.ts';
import type { RecordId } from '../database/adapter.ts';

export interface WriteEvent {
  readonly table: string;
  readonly action: 'create' | 'update' | 'delete';
  readonly values?: Row | undefined;
  readonly ids?: readonly RecordId[] | undefined;
}

/** Run inside the transaction of the write, so a thrown error undoes all of it. */
export interface WriteHooks {
  /** The values returned replace the given ones and are checked again. */
  readonly before?: (event: WriteEvent) => Row | undefined | Promise<Row | undefined>;
  readonly after?: (event: WriteEvent) => void | Promise<void>;
}

type Replaced = Row | undefined | Promise<Row | undefined>;

/**
 * Run inside the transaction of the write: a thrown error undoes all of it. A hook is code
 * of the installation, so it may set fields the caller may not; the row filter of the
 * caller still has to hold afterwards.
 */
export interface TableHooks {
  /** The values returned replace the given ones and are checked again. */
  readonly beforeCreate?: (event: WriteEvent) => Replaced;
  readonly beforeUpdate?: (event: WriteEvent) => Replaced;
  readonly beforeDelete?: (event: WriteEvent) => void | Promise<void>;
  readonly afterCreate?: (event: WriteEvent) => void | Promise<void>;
  readonly afterUpdate?: (event: WriteEvent) => void | Promise<void>;
  readonly afterDelete?: (event: WriteEvent) => void | Promise<void>;
}

const before = { create: 'beforeCreate', update: 'beforeUpdate', delete: 'beforeDelete' } as const;
const after = { create: 'afterCreate', update: 'afterUpdate', delete: 'afterDelete' } as const;

/** `base` first, then the hooks of the table in order, each given what the last returned. */
export function chained(
  base: WriteHooks,
  of: (table: string) => readonly TableHooks[],
): WriteHooks {
  return {
    async before(event) {
      let values = await base.before?.(event);
      for (const hooks of of(event.table)) {
        const current = values === undefined ? event : { ...event, values };
        const replaced = await hooks[before[event.action]]?.(current);
        if (replaced) values = replaced;
      }
      return values;
    },
    async after(event) {
      await base.after?.(event);
      for (const hooks of of(event.table)) await hooks[after[event.action]]?.(event);
    },
  };
}
