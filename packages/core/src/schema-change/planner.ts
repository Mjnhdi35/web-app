/** Checks changes against the definitions and the data, and says what each step costs. */
import type { SchemaReader } from '../database/adapter.ts';
import { columnIn, Draft } from './draft.ts';
import { readVersion } from './history.ts';
import { planChange } from './kinds/index.ts';
import type { Verdict } from './kinds/kind.ts';
import { referenceSteps, type Change, type Requested } from './requests.ts';
import { protectSystemTables } from './rules.ts';

export type { Cost } from './kinds/kind.ts';

export interface Step extends Verdict {
  readonly change: Change;
}

export interface Plan {
  /** The schema version the plan was made from. */
  readonly baseVersion: number;
  readonly steps: readonly Step[];
  readonly destructive: boolean;
}

/** One at a time, because the target of a reference may be made earlier in the same plan. */
async function* writtenOut(draft: Draft, changes: readonly Requested[]): AsyncGenerator<Change> {
  for (const change of changes) {
    if (change.kind === 'add_reference') {
      const target = await draft.existing(change.target);
      yield* referenceSteps(change, columnIn(target, change.target, 'id').model.type);
    } else yield change;
  }
}

export async function buildPlan(
  reader: SchemaReader,
  changes: readonly Requested[],
): Promise<Plan> {
  const draft = new Draft(reader);
  const steps: Step[] = [];
  for await (const change of writtenOut(draft, changes)) {
    await protectSystemTables(draft, change);
    steps.push({ change, ...(await planChange(draft, change)) });
  }
  return {
    baseVersion: await readVersion(reader),
    steps,
    destructive: steps.some((step) => step.destructive),
  };
}
