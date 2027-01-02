import type { RequestHandler, Response } from 'express';
import { sendError } from './errors.ts';

const MOST = 1000;
const KEEP_OPEN_MS = 30_000;
/** A reader this far behind is cut; it connects again and reads afresh. */
const MOST_WAITING = 64 * 1024;

export interface ChangeStreamsOptions {
  /** The names of the public endpoints that show one of these tables now. */
  readonly shownBy: (tables: readonly string[]) => Promise<readonly string[]>;
  readonly log: (line: string) => void;
  readonly most?: number;
  readonly keepOpenMs?: number;
}

/** Tells pages that listen which public content changed (ADR 0023). */
export class ChangeStreams {
  readonly #options: ChangeStreamsOptions;
  readonly #open = new Set<Response>();
  readonly #keepOpen: NodeJS.Timeout;
  #waiting = new Set<string>();
  #telling = false;
  #closed = false;

  constructor(options: ChangeStreamsOptions) {
    this.#options = options;
    this.#keepOpen = setInterval(() => {
      this.#write(':\n\n');
    }, options.keepOpenMs ?? KEEP_OPEN_MS);
    this.#keepOpen.unref();
  }

  readonly route: RequestHandler = (_request, response) => {
    if (this.#closed || this.#open.size >= (this.#options.most ?? MOST)) {
      sendError(response, 503);
      return;
    }
    this.#open.add(response);
    response.on('close', () => this.#open.delete(response));
    // The second header keeps nginx from holding back what is written.
    response.set({ 'content-type': 'text/event-stream', 'x-accel-buffering': 'no' });
    response.write(':\n\n');
  };

  /** What changes while the names are looked up is told together with the next lookup. */
  async tell(tables: readonly string[]): Promise<void> {
    if (this.#open.size === 0) return;
    for (const table of tables) this.#waiting.add(table);
    if (this.#telling) return;
    this.#telling = true;
    try {
      while (this.#waiting.size > 0) {
        const now = [...this.#waiting];
        this.#waiting = new Set();
        for (const endpoint of await this.#options.shownBy(now)) {
          this.#write(`data: ${JSON.stringify({ endpoint })}\n\n`);
        }
      }
    } catch (error) {
      this.#options.log(`changes: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally {
      this.#telling = false;
    }
  }

  /** Ends the streams, for which a server that closes would wait. */
  close(): void {
    this.#closed = true;
    clearInterval(this.#keepOpen);
    for (const response of this.#open) response.end();
  }

  #write(text: string): void {
    for (const response of this.#open) {
      if (response.writableLength > MOST_WAITING) response.destroy();
      else response.write(text);
    }
  }
}
