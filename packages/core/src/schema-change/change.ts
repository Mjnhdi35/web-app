/** Plans and applies changes of definitions, and reads their history. */
import { type Caller, requireAdministrator } from '../access/access.ts';
import type { Adapter } from '../database/adapter.ts';
import type { DefinitionCache } from '../metadata/cache.ts';
import { listRows, readRows, systemTable } from '../metadata/system-records.ts';
import { CHANGE_STEPS, CHANGES, FIELDS, TABLES, USERS } from '../metadata/system-tables.ts';
import type { Row } from '../model/definition.ts';
import { AdapterError, SchemaError } from '../model/errors.ts';
import { type Outcome, raiseVersions, readVersion, record } from './history.ts';
import { applyChange } from './kinds/index.ts';
import { buildPlan, type Plan } from './planner.ts';
import { parseChanges, type Requested, type SchemaChange } from './requests.ts';
import { systemTables } from './site.ts';

/** Only the changes and the version are used; everything else is worked out again. */
export interface PlanToApply {
  readonly baseVersion: number;
  readonly steps: readonly { readonly change: unknown }[];
}

export interface ApplyOptions {
  readonly confirmDataLoss?: boolean;
  readonly actorId?: number;
}

/** The system tables a plan may alter; their records are counted and converted like any other. */
const lockable = new Set([USERS, TABLES, FIELDS]);

function tablesOf(changes: readonly Requested[]): string[] {
  const names = changes.flatMap((change) => [
    change.table,
    ...(change.kind === 'add_relation' || change.kind === 'add_reference' ? [change.target] : []),
    ...(change.kind === 'add_many_to_many' ? [change.through] : []),
  ]);
  // One order for everyone, so two lockers cannot wait for each other. A reader of a definition
  // reads sys_tables before sys_fields, so they are locked in that order.
  const order = (name: string) => [TABLES, FIELDS, name].indexOf(name);
  return [...new Set(names)]
    .filter((name) => lockable.has(name) || !name.startsWith('sys_'))
    .sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
}

export class ChangeService {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;

  constructor({ adapter, definitions }: { adapter: Adapter; definitions: DefinitionCache }) {
    if (!adapter.capabilities.transactionalSchemaChanges) {
      throw new SchemaError('this database cannot change the schema in a transaction');
    }
    this.#adapter = adapter;
    this.#definitions = definitions;
  }

  async plan(caller: Caller, changes: readonly SchemaChange[]): Promise<Plan> {
    requireAdministrator(caller);
    const parsed = parseChanges(changes);
    return this.#adapter.readSchema((reader) => buildPlan(reader, parsed));
  }

  async apply(
    caller: Caller,
    plan: PlanToApply,
    { confirmDataLoss = false, actorId }: ApplyOptions = {},
  ): Promise<{ readonly version: number }> {
    requireAdministrator(caller);
    const changes = parseChanges(plan.steps.map((step) => step.change));
    const startedAt = new Date().toISOString();
    const actor = actorId ?? (typeof caller === 'string' ? null : caller.userId);
    let running: number | undefined;
    let checked: Plan | undefined;
    try {
      const applied = await this.#adapter.changeSchema(async (writer) => {
        const version = await readVersion(writer);
        if (version !== plan.baseVersion) {
          throw new SchemaError(
            'the schema changed since this plan was made; plan again',
            'conflict',
          );
        }
        // A record written after the count would be lost without being confirmed.
        await writer.lockTables(tablesOf(changes));
        // Built again under the lock: the plan given to us is not trusted.
        checked = await buildPlan(writer, changes);
        if (checked.destructive && !confirmDataLoss) {
          throw new SchemaError('this change loses data; confirm it to apply', 'conflict');
        }
        let system = await systemTables(writer);
        const touched = new Set<number>();
        for (const [index, { change }] of checked.steps.entries()) {
          running = index;
          for (const id of await applyChange({ writer, system }, change)) touched.add(id);
          // The later steps write the records with the columns these tables have now.
          if (change.table === TABLES || change.table === FIELDS) {
            system = await systemTables(writer);
          }
        }
        await raiseVersions(writer, system, touched);
        const id = await record(writer, system, { plan: checked, actorId: actor, startedAt });
        return { version: id };
      });
      this.#definitions.clear();
      return applied;
    } catch (error) {
      if (error instanceof AdapterError && running !== undefined && checked !== undefined) {
        const failure = { step: running, message: error.message };
        await this.#recordFailure({ plan: checked, actorId: actor, startedAt, failure }, error);
      }
      throw error;
    }
  }

  /** In a transaction of its own, because the one of the change was undone. */
  async #recordFailure(failed: Outcome, error: AdapterError): Promise<void> {
    try {
      await this.#adapter.changeSchema(async (writer) => {
        await record(writer, await systemTables(writer), failed);
      });
    } catch (recordError) {
      throw new AggregateError([error, recordError], 'the failed change was not recorded', {
        cause: recordError,
      });
    }
  }

  async listChanges(caller: Caller, query: unknown = {}): Promise<Row[]> {
    requireAdministrator(caller);
    return listRows(this.#adapter, CHANGES, 'id', true, query);
  }

  /** A change with its steps. */
  async getChange(caller: Caller, id: number): Promise<Row> {
    requireAdministrator(caller);
    const changes = await systemTable(this.#adapter, CHANGES);
    const steps = await systemTable(this.#adapter, CHANGE_STEPS);
    return this.#adapter.readRecords(async (reader) => {
      const [change] = await readRows(reader, changes, {
        condition: { column: 'id', op: 'eq', value: id },
        limit: 1,
      });
      if (change === undefined) throw new SchemaError('no such change', 'not_found');
      const own = await readRows(reader, steps, {
        condition: { column: 'change_id', op: 'eq', value: id },
        limit: 10_000,
      });
      return { ...change, steps: own };
    });
  }
}
