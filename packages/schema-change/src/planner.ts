/** Checks changes against the definitions and the data, and says what each step costs. */
import type { SchemaReader } from '@web-app/database';
import { columnIn, Draft } from './draft.ts';
import { readVersion } from './history.ts';
import { planChange } from './kinds/index.ts';
import type { Verdict } from './kinds/kind.ts';
import { below } from './refusal.ts';
import { referenceSteps, type Asked, type Change } from './requests.ts';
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

/** A reference takes the type of its column from the target, which the same plan may make. */
async function writtenOut(draft: Draft, { change }: Asked): Promise<Change[]> {
  if (change.kind !== 'add_reference') return [change];
  const target = await draft.existing(change.target);
  return referenceSteps(change, columnIn(target, change.target, 'id').model.type);
}

export async function buildPlan(reader: SchemaReader, asked: readonly Asked[]): Promise<Plan> {
  const draft = new Draft(reader);
  const steps: Step[] = [];
  for (const one of asked) {
    try {
      for (const change of await writtenOut(draft, one)) {
        await protectSystemTables(draft, change);
        steps.push({ change, ...(await planChange(draft, change)) });
      }
    } catch (error) {
      throw below(String(one.at), error);
    }
  }
  return {
    baseVersion: await readVersion(reader),
    steps,
    destructive: steps.some((step) => step.destructive),
  };
}
