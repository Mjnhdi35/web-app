import { SingleFlight } from '@web-app/flow-control/single-flight';
import type { RequestHandler } from 'express';

/** One miss says little, and it would take every process out at the same moment. */
const MISSES = 3;
const ASK_EVERY_MS = 1000;
const ANSWER_WITHIN_MS = 2000;

/** Whether requests should be sent to this process. */
export class Readiness {
  readonly #ask: () => Promise<unknown>;
  readonly #now: () => number;
  readonly #asking = new SingleFlight<'database', void>();
  #askedAt = -Infinity;
  #misses = 0;
  #stopping = false;

  constructor(ask: () => Promise<unknown>, now: () => number = Date.now) {
    this.#ask = ask;
    this.#now = now;
  }

  get stopping(): boolean {
    return this.#stopping;
  }

  /** From now on a proxy should send requests elsewhere. */
  stop(): void {
    this.#stopping = true;
  }

  /** Anybody may call this often, so the database is asked at most once a second. */
  async ready(): Promise<boolean> {
    if (!this.#stopping && this.#now() - this.#askedAt >= ASK_EVERY_MS) {
      await this.#asking.run('database', () => this.#count());
    }
    return !this.#stopping && this.#misses < MISSES;
  }

  async #count(): Promise<void> {
    this.#askedAt = this.#now();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('the database did not answer in time'));
      }, ANSWER_WITHIN_MS);
    });
    try {
      await Promise.race([this.#ask(), late]);
      this.#misses = 0;
    } catch {
      this.#misses += 1;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function readyRoute(readiness: Readiness): RequestHandler {
  return async (_request, response) => {
    const ready = await readiness.ready();
    response.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not ready' });
  };
}

/** A client that keeps its connection would send its next request into a closing server. */
export function closeWhenStopping(readiness: Readiness): RequestHandler {
  return (_request, response, next) => {
    if (readiness.stopping) response.set('connection', 'close');
    next();
  };
}
