/**
 * Texts that may be lost at any moment: what is kept here can always be worked out again. No
 * method fails because the store is away; then nothing is found and nothing is kept.
 */
export interface Cache {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, seconds: number): Promise<void>;
  /** A text that stays the same until the name is renewed. A key made with it is then lost. */
  version(name: string): Promise<string>;
  renew(names: readonly string[]): Promise<void>;
}
