/** How a program is told to end. */
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/**
 * Calls `stop` once. Windows has no signal to stop a program with; process managers send the
 * word `shutdown` instead.
 */
export function onStop(stop: (reason: string) => Promise<void>): void {
  const begin = (reason: string) => {
    // A second signal then gets the default behaviour and ends the process at once.
    for (const name of SIGNALS) process.removeListener(name, begin);
    process.removeListener('message', onMessage);
    void stop(reason).finally(() => {
      // The channel to a parent would keep the process alive.
      if (process.connected) process.disconnect?.();
    });
  };
  const onMessage = (message: unknown) => {
    if (message === 'shutdown') begin('shutdown');
  };
  for (const name of SIGNALS) process.on(name, begin);
  process.on('message', onMessage);
}

/** Several processes may write to one log. */
export const logAs = (program: string) => (line: string) => {
  console.log(`${program} ${String(process.pid)} ${line}`);
};
