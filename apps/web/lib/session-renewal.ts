/**
 * Joins the API client, which learns that the session ended, and the dialog that asks to sign
 * in. Calls that were refused wait here, so what was typed stays on the page.
 */
let waiting: PromiseWithResolvers<undefined> | undefined;
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

/** Resolves once somebody has signed in again. */
export function renewal(): Promise<undefined> {
  if (waiting === undefined) {
    waiting = Promise.withResolvers<undefined>();
    notify();
  }
  return waiting.promise;
}

export function renewed(): void {
  waiting?.resolve(undefined);
  waiting = undefined;
  notify();
}

export const sessionEnded = (): boolean => waiting !== undefined;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
