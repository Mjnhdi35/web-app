/**
 * Says to every process which names changed. A notice can be lost, so nothing may be wrong
 * without it, only later. Telling never fails.
 */
export interface Notices {
  tell(names: readonly string[]): Promise<void>;
  /** The process that tells hears it too. Answers how to stop listening. */
  listen(listener: (names: readonly string[]) => void): () => void;
}
