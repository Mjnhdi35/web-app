import { createClient } from '@redis/client';

/** An answer that takes longer is worth less than asking the database. */
const COMMAND_MS = 100;
const CONNECT_MS = 5000;
const LONGEST_PAUSE_MS = 3000;
const SAY_EVERY_MS = 60_000;

const clientFor = (url: string, started: () => boolean) =>
  createClient({
    url,
    // While the server is away a command fails at once and is not kept for later.
    disableOfflineQueue: true,
    commandOptions: { timeout: COMMAND_MS, rejectInFlight: true },
    maintNotifications: 'disabled',
    socket: {
      connectTimeout: CONNECT_MS,
      // At the start a server that is away is a mistake in the settings; later it comes back.
      reconnectStrategy: (retries) =>
        started() && Math.min(50 * 2 ** Math.min(retries, 6), LONGEST_PAUSE_MS),
    },
  });

export type RedisClient = ReturnType<typeof clientFor>;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

/** A server that may go away at any moment without anybody failing because of it. */
export class Connection {
  readonly #client: RedisClient;
  readonly #log: (line: string) => void;
  #started = false;
  #saidAt = -Infinity;

  constructor(url: string, log: (line: string) => void) {
    this.#log = log;
    this.#client = clientFor(url, () => this.#started);
    this.#client.on('error', (error: unknown) => {
      this.#say(error);
    });
  }

  /** Refused when the server cannot be reached. */
  async open(): Promise<void> {
    try {
      await this.#client.connect();
    } catch (error) {
      // The address may hold a password, so it is not repeated.
      throw new Error(`REDIS_URL cannot be reached: ${messageOf(error)}`, { cause: error });
    }
    this.#started = true;
  }

  /** What the command answers, or undefined when it failed. */
  async quietly<T>(command: (client: RedisClient) => Promise<T>): Promise<T | undefined> {
    try {
      return await command(this.#client);
    } catch (error) {
      this.#say(error);
      return undefined;
    }
  }

  /** Listens until the connection closes, also after the server was away. */
  async subscribe(channel: string, listener: (message: string) => void): Promise<void> {
    await this.#client.subscribe(channel, listener);
  }

  close(): void {
    this.#client.destroy();
  }

  /** At most once a minute: while the server is away every request would say the same. */
  #say(error: unknown): void {
    if (!this.#started || Date.now() - this.#saidAt < SAY_EVERY_MS) return;
    this.#saidAt = Date.now();
    this.#log(`redis: ${messageOf(error)}`);
  }
}
