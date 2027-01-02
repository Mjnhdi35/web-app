import { check, type z } from '@web-app/validation';
import type { Cache } from '@web-app/cache';
import { SingleFlight } from '@web-app/flow-control/single-flight';

/** In characters. A longer answer is given and not kept. */
const LONGEST = 256 * 1024;

export interface AnswersOptions {
  readonly cache: Cache;
  /** How long an answer is kept, and so how old one can be when a notice of a write is lost. */
  readonly seconds: number;
}

/** What a question depends on. Anything else it depends on must be part of `question`. */
export interface Source {
  readonly revision: number;
  readonly table: string;
  readonly question: string;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Answers made from one table, used again until that table or the metadata changes (ADR 0023). */
export class Answers {
  readonly #cache: Cache;
  readonly #seconds: number;
  readonly #making = new SingleFlight<string, unknown>();

  constructor({ cache, seconds }: AnswersOptions) {
    this.#cache = cache;
    this.#seconds = seconds;
  }

  /** What `make` throws is not kept. */
  async get<T>(source: Source, shape: z.ZodType<T>, make: () => Promise<T>): Promise<T> {
    // Read before the records: a write in between leaves the answer under a version that is gone.
    const version = await this.#cache.version(source.table);
    const key = ['answer', source.revision, version, source.question].join(':');
    const kept = await this.#cache.get(key);
    if (kept !== undefined) {
      // The store is outside this process, so what comes from it is looked at.
      const found = check(shape, parsed(kept));
      if (found.ok) return found.value;
    }
    const made = await this.#making.run(key, async () => {
      const answer = await make();
      const text = JSON.stringify(answer);
      if (text.length <= LONGEST) await this.#cache.set(key, text, this.#seconds);
      return answer;
    });
    return shape.parse(made);
  }

  forget(tables: readonly string[]): Promise<void> {
    return this.#cache.renew(tables);
  }
}
