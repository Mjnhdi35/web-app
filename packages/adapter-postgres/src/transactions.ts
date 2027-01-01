import { setTimeout as sleep } from 'node:timers/promises';
import { AdapterError } from '@web-app/model';
import type { Knex } from 'knex';
import { toAdapterError } from './errors.ts';

/** How often a write is run before a collision with another one is reported. */
const ATTEMPTS = 4;
const MAX_PAUSE_MS = 50;

/** For each connection so many may wait; more would only wait until they are given up. */
const WAITING_PER_CONNECTION = 20;

/** Ways to run work in a transaction, whose errors come out neutral. */
export function transactionsOf(db: Knex, pool = Infinity) {
  const most = pool * (1 + WAITING_PER_CONNECTION);
  let begun = 0;
  const run = async <T>(
    work: (trx: Knex.Transaction) => Promise<T>,
    config: Knex.TransactionConfig = {},
  ): Promise<T> => {
    if (begun >= most) {
      throw new AdapterError('unavailable', 'too much is waiting for the database; try again');
    }
    begun += 1;
    try {
      return await db.transaction(work, config);
    } catch (error) {
      throw toAdapterError(error);
    } finally {
      begun -= 1;
    }
  };

  const repeated = async <T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await run(work);
      } catch (error) {
        const collided = error instanceof AdapterError && error.kind === 'collision';
        // Inside a transaction of somebody else only that one could be run again.
        if (!collided || db.isTransaction || attempt === ATTEMPTS) throw error;
        // Of random length, so that two which met do not meet again.
        await sleep(Math.random() * MAX_PAUSE_MS);
      }
    }
  };

  return {
    run,
    /** Runs the work again after a collision, so it must start from nothing each time. */ repeated,
  };
}
