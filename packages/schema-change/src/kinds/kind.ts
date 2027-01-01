import type { stepCosts } from '@web-app/validation';
import type { Draft } from '../draft.ts';
import type { Change } from '../requests.ts';
import type { Site } from '../site.ts';

/** What the database does with the existing records. */
export type Cost = (typeof stepCosts)[number];

export interface Verdict {
  readonly cost: Cost;
  /** Records, or values in the column, that the step throws away or alters. */
  readonly lost: number;
  readonly destructive: boolean;
}

export type ChangeKind = Change['kind'];
export type ChangeOf<K extends ChangeKind> = Extract<Change, { kind: K }>;

/** One kind of change: how it is checked, and how it is carried out. */
export interface Kind<K extends ChangeKind> {
  /** Refuses what cannot be done, says what it costs and brings the draft up to date. */
  plan(draft: Draft, change: ChangeOf<K>): Promise<Verdict>;
  /** The real table first, then the records about it. Returns the tables whose definition changed. */
  apply(site: Site, change: ChangeOf<K>): Promise<readonly number[]>;
}

export const verdict = (cost: Cost = 'instant', lost = 0, destructive = lost > 0): Verdict => ({
  cost,
  lost,
  destructive,
});
