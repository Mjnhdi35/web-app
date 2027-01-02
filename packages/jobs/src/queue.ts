/** What must still be done, kept in the database (ADR 0034). */
import { type Caller, requireAdministrator } from '@web-app/access';
import type { Adapter, RecordWriter } from '@web-app/database';
import { pauseAfter } from '@web-app/flow-control/pause';
import { type DefinitionCache, JOBS, tableOf } from '@web-app/metadata';
import { AdapterError, equals, type Filter, SchemaError } from '@web-app/model';
import { sysJob } from '@web-app/validation';

/** A job is run so many times before it is left to a person. */
export const MAX_ATTEMPTS = 5;
const PAUSE = { firstMs: 10_000, mostMs: 60 * 60 * 1000 };
const MAX_ERROR = 500;

export interface NewJob {
  readonly kind: string;
  readonly input?: Readonly<Record<string, unknown>>;
  /** Not before this time; at once without it. */
  readonly dueAt?: Date;
  /** Of two jobs with the same, the second is refused. */
  readonly onceKey?: string;
}

/** A job that this worker holds until `heldUntil`. */
export interface HeldJob {
  readonly id: number;
  readonly kind: string;
  readonly input: unknown;
  /** From 1 on. */
  readonly attempt: number;
  readonly heldUntil: string;
}

export interface QueueDependencies {
  readonly adapter: Adapter;
  readonly definitions: DefinitionCache;
  readonly now?: () => Date;
}

/** Only the worker that still holds the job matches: another one has a time of its own. */
const held = ({ id, attempt, heldUntil }: HeldJob): Filter => ({
  and: [
    equals('id', id),
    equals('state', 'running'),
    equals('attempts', attempt),
    equals('due_at', heldUntil),
  ],
});

export class JobQueue {
  readonly #adapter: Adapter;
  readonly #definitions: DefinitionCache;
  readonly #now: () => Date;

  constructor({ adapter, definitions, now = () => new Date() }: QueueDependencies) {
    if (!adapter.capabilities.skipsHeldRecords) {
      throw new Error('this database cannot hand out jobs to several workers');
    }
    this.#adapter = adapter;
    this.#definitions = definitions;
    this.#now = now;
  }

  #in(ms: number): string {
    return new Date(this.#now().getTime() + ms).toISOString();
  }

  /**
   * Answers what adds a job in the transaction of the change that causes it, so that both happen
   * or neither. Asked for before that transaction: reading the definition takes a connection, and
   * writes that each hold one while they wait for a second would wait for each other.
   */
  async adder(): Promise<(writer: RecordWriter, job: NewJob) => Promise<number>> {
    const table = await tableOf(this.#definitions, JOBS);
    return (writer, job) =>
      writer.insert(table, {
        kind: job.kind,
        input: job.input ?? {},
        state: 'waiting',
        attempts: 0,
        due_at: (job.dueAt ?? this.#now()).toISOString(),
        once_key: job.onceKey ?? null,
        created_at: this.#now().toISOString(),
      });
  }

  /** False when there is a job with the same key already. */
  async addOnce(job: NewJob & { readonly onceKey: string }): Promise<boolean> {
    const add = await this.adder();
    try {
      await this.#adapter.writeRecords((writer) => add(writer, job));
      return true;
    } catch (error) {
      if (error instanceof AdapterError && error.kind === 'duplicate_value') return false;
      throw error;
    }
  }

  /**
   * The job that has been due for longest. One whose worker stopped extending it is due again,
   * which is how a job outlives its worker.
   */
  async take(kinds: readonly string[], holdMs: number): Promise<HeldJob | undefined> {
    const table = await tableOf(this.#definitions, JOBS);
    const due: Filter = {
      and: [
        { column: 'due_at', op: 'lte', value: this.#in(0) },
        { column: 'kind', op: 'in', value: kinds },
      ],
    };
    return this.#adapter.writeRecords(async (writer) => {
      for (;;) {
        const row = await writer.holdFirst(table, due, 'due_at');
        if (row === undefined) return undefined;
        const { id, kind, input, attempts } = sysJob.parse(row);
        if (attempts < MAX_ATTEMPTS) {
          const attempt = attempts + 1;
          const heldUntil = this.#in(holdMs);
          const values = { state: 'running', attempts: attempt, due_at: heldUntil };
          await writer.update(table, equals('id', id), values);
          return { id, kind, input, attempt, heldUntil };
        }
        // It took its worker down every time, and would go on doing so.
        await writer.update(table, equals('id', id), {
          state: 'failed',
          due_at: null,
          ended_at: this.#in(0),
          last_error: 'the worker stopped during the last attempt',
        });
      }
    });
  }

  /** Undefined when the job is no longer this worker's. */
  async extend(job: HeldJob, holdMs: number): Promise<HeldJob | undefined> {
    const heldUntil = this.#in(holdMs);
    return (await this.#change(held(job), { due_at: heldUntil }))
      ? { ...job, heldUntil }
      : undefined;
  }

  /** False when the job is no longer this worker's; then nothing is changed. */
  async done(job: HeldJob): Promise<boolean> {
    return this.#change(held(job), {
      state: 'done',
      due_at: null,
      ended_at: this.#in(0),
      last_error: null,
    });
  }

  /** Tried again after a pause, until it has been tried often enough. */
  async failed(job: HeldJob, error: unknown): Promise<boolean> {
    const last_error = (error instanceof Error ? error.message : 'unknown error').slice(
      0,
      MAX_ERROR,
    );
    return this.#change(
      held(job),
      job.attempt < MAX_ATTEMPTS
        ? { state: 'waiting', due_at: this.#in(pauseAfter(job.attempt, PAUSE)), last_error }
        : { state: 'failed', due_at: null, ended_at: this.#in(0), last_error },
    );
  }

  /** Gives a failed job all its attempts again. */
  async retry(caller: Caller, id: number): Promise<void> {
    requireAdministrator(caller);
    const failed: Filter = { and: [equals('id', id), equals('state', 'failed')] };
    const values = { state: 'waiting', attempts: 0, due_at: this.#in(0), ended_at: null };
    if (!(await this.#change(failed, values))) {
      throw new SchemaError('only a failed job can be tried again', 'conflict');
    }
  }

  async #change(filter: Filter, values: Readonly<Record<string, unknown>>): Promise<boolean> {
    const table = await tableOf(this.#definitions, JOBS);
    const changed = await this.#adapter.writeRecords((writer) =>
      writer.update(table, filter, values),
    );
    return changed.length > 0;
  }
}
