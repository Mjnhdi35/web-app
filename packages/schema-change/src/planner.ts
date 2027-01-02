/** Checks changes against the definitions and the data, and says what each step costs. */
import type { SchemaReader } from '@web-app/database';
import { Draft } from './draft.ts';
import { readVersion } from './history.ts';
import { planChange } from './kinds/index.ts';
import type { Verdict } from './kinds/kind.ts';
import { below } from './refusal.ts';
import type { Change } from './requests.ts';
import { protectSystemTables } from './rules.ts';
import { type Asked, writtenOut } from './shorthands.ts';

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

export async function buildPlan(reader: SchemaReader, asked: readonly Asked[]): Promise<Plan> {
  const draft = new Draft(reader);
  const steps: Step[] = [];
  for (const one of asked) {
    try {
      for await (const change of writtenOut(draft, one.change)) {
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
