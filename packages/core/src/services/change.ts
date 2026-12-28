import type { Adapter } from '../database/adapter.ts';
import { raiseVersions, record, runStep, systemTables, type Outcome } from '../changes/apply.ts';
import { parseChanges, type Change, type SchemaChange } from '../changes/requests.ts';
import { AdapterError, SchemaError } from '../errors.ts';
import { buildPlan, readVersion, type Plan } from '../changes/planner.ts';

export interface SchemaChanges {
  plan(changes: readonly SchemaChange[]): Promise<Plan>;
  apply(
    /** Only the changes and the version are used; everything else is worked out again. */
    plan: {
      readonly baseVersion: number;
      readonly steps: readonly { readonly change: unknown }[];
    },
    options?: { readonly confirmDataLoss?: boolean; readonly actorId?: number },
  ): Promise<{ readonly version: number }>;
}

/** Every table whose records a plan may count or alter. */
function tablesOf(changes: readonly Change[]): string[] {
  const names = changes.flatMap((change) => [
    change.table,
    ...(change.kind === 'add_relation' ? [change.target] : []),
    ...(change.kind === 'add_many_to_many' ? [change.through] : []),
  ]);
  // One order for everyone, so two lockers cannot wait for each other.
  return [...new Set(names)].filter((name) => !name.startsWith('sys_')).sort();
}

export function createSchemaChanges(adapter: Adapter): SchemaChanges {
  if (!adapter.capabilities.transactionalSchemaChanges) {
    throw new SchemaError('this database cannot change the schema in a transaction');
  }
  return {
    async plan(changes) {
      const parsed = parseChanges(changes);
      return adapter.readSchema((reader) => buildPlan(reader, parsed));
    },

    async apply(plan, { confirmDataLoss = false, actorId } = {}) {
      const changes = parseChanges(plan.steps.map((step) => step.change));
      const startedAt = new Date().toISOString();
      const actor = actorId ?? null;
      let running: number | undefined;
      let checked: Plan | undefined;
      try {
        return await adapter.changeSchema(async (writer) => {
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
          const system = await systemTables(writer);
          const touched = new Set<number>();
          for (const [index, change] of changes.entries()) {
            running = index;
            for (const id of await runStep(writer, system, change)) touched.add(id);
          }
          await raiseVersions(writer, system, touched, version + 1);
          await record(writer, system, { plan: checked, actorId: actor, startedAt });
          return { version: version + 1 };
        });
      } catch (error) {
        if (error instanceof AdapterError && running !== undefined && checked !== undefined) {
          const failed: Outcome = {
            plan: checked,
            actorId: actor,
            startedAt,
            failure: { step: running, message: error.message },
          };
          try {
            await adapter.changeSchema(async (writer) => {
              await record(writer, await systemTables(writer), failed);
            });
          } catch (recordError) {
            throw new AggregateError([error, recordError], 'the failed change was not recorded', {
              cause: recordError,
            });
          }
        }
        throw error;
      }
    },
  };
}
