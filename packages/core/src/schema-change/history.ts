/** The record of what was changed, and the versions it raises. */
import type { SysSchemaChange, SysSchemaChangeStep } from '@web-app/validation';
import type { SchemaReader, SchemaWriter } from '../database/adapter.ts';
import { changedNow } from '../metadata/system-records.ts';
import { CHANGE_STEPS, CHANGES, TABLES } from '../metadata/system-tables.ts';
import type { Plan } from './planner.ts';
import type { SystemTables } from './site.ts';

/** The id of the last change that was applied; 0 before the first. */
export async function readVersion(reader: SchemaReader): Promise<number> {
  const applied = await reader.latest(CHANGES, { status: 'applied' });
  return Number(applied?.['id'] ?? 0);
}

export async function raiseVersions(
  writer: SchemaWriter,
  system: SystemTables,
  tableIds: ReadonlySet<number>,
): Promise<void> {
  for (const id of tableIds) {
    // A table deleted later in the same change has no row and needs none.
    const [record] = await writer.find(TABLES, { id });
    if (record === undefined) continue;
    await writer.update(
      system(TABLES),
      { id },
      {
        version: Number(record['version']) + 1,
        ...changedNow(),
      },
    );
  }
}

export interface Outcome {
  readonly plan: Plan;
  readonly actorId: number | null;
  readonly startedAt: string;
  /** The step that failed and why; undefined when all were applied. */
  readonly failure?: { readonly step: number; readonly message: string };
}

/** Records the change and its steps, and returns its id: the version of the schema. */
export async function record(
  writer: SchemaWriter,
  system: SystemTables,
  { plan, actorId, startedAt, failure }: Outcome,
): Promise<number> {
  const changeId = await writer.insert(system(CHANGES), {
    base_change_id: plan.baseVersion === 0 ? null : plan.baseVersion,
    request: plan.steps.map((step) => step.change),
    status: failure === undefined ? 'applied' : 'failed',
    error: failure?.message ?? null,
    actor_id: actorId,
    created_at: startedAt,
    finished_at: new Date().toISOString(),
  } satisfies Omit<SysSchemaChange, 'id'>);
  for (const [index, { change, cost, destructive }] of plan.steps.entries()) {
    // After a failure the whole transaction is undone, so no step stays applied.
    const failed = failure?.step === index;
    const unapplied = failed ? 'failed' : 'planned';
    await writer.insert(system(CHANGE_STEPS), {
      change_id: changeId,
      position: index + 1,
      operation: change,
      cost,
      loses_data: destructive,
      status: failure === undefined ? 'applied' : unapplied,
      error: failed ? failure.message : null,
    } satisfies Omit<SysSchemaChangeStep, 'id'>);
  }
  return changeId;
}
