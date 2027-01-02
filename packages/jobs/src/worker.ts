/** Takes jobs and does them, several at once (ADR 0034). */
import { setTimeout as sleep } from 'node:timers/promises';
import type { HeldJob, JobQueue } from './queue.ts';

const MINUTE_MS = 60_000;

export interface JobKind {
  readonly kind: string;
  /**
   * A job can run twice: when a worker dies after the work and before saying so. What is done
   * here must notice a repeat, for which `job.id` stays the same.
   */
  readonly run: (job: HeldJob, signal: AbortSignal) => Promise<void>;
  /** The signal is given after this time, and the attempt has failed. */
  readonly limitMs?: number;
  /** One job in each such stretch of time, however many workers there are. */
  readonly everyMs?: number;
}

export interface WorkerOptions {
  readonly queue: JobQueue;
  readonly kinds: readonly JobKind[];
  readonly log: (line: string) => void;
  /** How many jobs at once. */
  readonly lanes?: number;
  /** How long to wait when there was nothing to do. */
  readonly idleMs?: number;
  /** A worker that says nothing for this long has lost its job. */
  readonly holdMs?: number;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

export class Worker {
  readonly #queue: JobQueue;
  readonly #kinds: ReadonlyMap<string, JobKind>;
  readonly #log: (line: string) => void;
  readonly #lanes: number;
  readonly #idleMs: number;
  readonly #holdMs: number;
  readonly #stopping = new AbortController();
  #running: Promise<unknown> | undefined;

  constructor(options: WorkerOptions) {
    this.#queue = options.queue;
    this.#kinds = new Map(options.kinds.map((kind) => [kind.kind, kind]));
    this.#log = options.log;
    this.#lanes = options.lanes ?? 4;
    this.#idleMs = options.idleMs ?? 1000;
    this.#holdMs = options.holdMs ?? MINUTE_MS;
  }

  start(): void {
    this.#running ??= Promise.all([
      this.#repeat(MINUTE_MS, async () => {
        await this.#addRepeating();
        return false;
      }),
      ...Array.from({ length: this.#lanes }, () =>
        this.#repeat(this.#idleMs, () => this.#takeOne()),
      ),
    ]);
  }

  /**
   * Takes nothing more and waits for what is running. What has not ended by then is done again
   * by another worker, once its time has run out.
   */
  async stop(withinMs: number): Promise<boolean> {
    this.#stopping.abort();
    const late = new AbortController();
    const ended = await Promise.race([
      Promise.resolve(this.#running).then(() => true),
      sleep(withinMs, false, { signal: late.signal }).catch(() => false),
    ]);
    late.abort();
    return ended;
  }

  /** Runs `work` until the worker stops, with a pause when it had nothing to do or failed. */
  async #repeat(pauseMs: number, work: () => Promise<boolean>): Promise<void> {
    const { signal } = this.#stopping;
    while (!signal.aborted) {
      let busy = false;
      try {
        busy = await work();
      } catch (error) {
        // The database may be away for a while; the worker stays.
        this.#log(`jobs: ${messageOf(error)}`);
      }
      if (!busy) await sleep(pauseMs, undefined, { signal }).catch(() => undefined);
    }
  }

  async #addRepeating(): Promise<void> {
    for (const { kind, everyMs } of this.#kinds.values()) {
      if (everyMs === undefined) continue;
      const stretch = Math.floor(Date.now() / everyMs);
      await this.#queue.addOnce({ kind, onceKey: `${kind}:${String(stretch)}` });
    }
  }

  async #takeOne(): Promise<boolean> {
    const job = await this.#queue.take([...this.#kinds.keys()], this.#holdMs);
    const kind = job === undefined ? undefined : this.#kinds.get(job.kind);
    if (job === undefined || kind === undefined) return false;
    await this.#do(job, kind);
    return true;
  }

  async #do(job: HeldJob, kind: JobKind): Promise<void> {
    const name = `job ${String(job.id)} (${job.kind})`;
    const over = new AbortController();
    const holding = this.#hold(job, over);
    const limit = setTimeout(
      () => {
        over.abort(new Error('the job took too long'));
      },
      kind.limitMs ?? 5 * MINUTE_MS,
    );
    let failure: { readonly error: unknown } | undefined;
    try {
      await Promise.race([kind.run(job, over.signal), rejected(over.signal)]);
    } catch (error) {
      failure = { error };
    } finally {
      clearTimeout(limit);
    }
    const last = await holding.end();
    const told =
      failure === undefined
        ? await this.#queue.done(last)
        : await this.#queue.failed(last, failure.error);
    if (!told) this.#log(`${name}: another worker has it by now`);
    else if (failure !== undefined) {
      this.#log(`${name}: attempt ${String(job.attempt)} failed: ${messageOf(failure.error)}`);
    }
  }

  /** Extends the time of the job while it runs, and ends the work when the job was lost. */
  #hold(job: HeldJob, over: AbortController) {
    const ended = new AbortController();
    let last = job;
    const extending = (async () => {
      for (;;) {
        await sleep(this.#holdMs / 3, undefined, { signal: ended.signal });
        try {
          const extended = await this.#queue.extend(last, this.#holdMs);
          if (extended === undefined) {
            over.abort(new Error('the job was lost to another worker'));
            return;
          }
          last = extended;
        } catch (error) {
          this.#log(`jobs: ${messageOf(error)}`);
        }
      }
    })().catch(() => undefined);
    return {
      end: async () => {
        ended.abort();
        await extending;
        return last;
      },
    };
  }
}

function rejected(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('the job was ended'));
    });
  });
}
