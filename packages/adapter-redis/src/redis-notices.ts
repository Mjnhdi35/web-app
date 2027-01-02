import { LocalNotices, type Notices } from '@web-app/notices';
import { check, z } from '@web-app/validation';
import type { Connection } from './connection.ts';

const CHANNEL = 'wa:changes';
const message = z
  .string()
  .max(1_000_000)
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue('not JSON');
      return z.NEVER;
    }
  })
  .pipe(z.array(z.string()).min(1));

/** Hears its own notices through the server too, so that every process does the same. */
export class RedisNotices implements Notices {
  readonly #commands: Connection;
  readonly #heard = new LocalNotices();

  constructor(commands: Connection) {
    this.#commands = commands;
  }

  /** `subscriber` is a connection of its own: one that listens takes few other commands. */
  async start(subscriber: Connection): Promise<void> {
    await subscriber.subscribe(CHANNEL, (text) => {
      const names = check(message, text);
      if (names.ok) void this.#heard.tell(names.value);
    });
  }

  async tell(names: readonly string[]): Promise<void> {
    await this.#commands.quietly((client) => client.publish(CHANNEL, JSON.stringify(names)));
  }

  listen(listener: (names: readonly string[]) => void): () => void {
    return this.#heard.listen(listener);
  }
}
