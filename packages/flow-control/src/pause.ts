/** How long to wait before something that failed is tried again. */
export interface PauseLimits {
  readonly firstMs: number;
  readonly mostMs: number;
}

/**
 * Four times as long after each failure, up to the most. Between half and all of it is taken at
 * random, so that what failed together is not tried again together.
 */
export function pauseAfter(
  failures: number,
  { firstMs, mostMs }: PauseLimits,
  random: () => number = Math.random,
): number {
  const whole = Math.min(mostMs, firstMs * 4 ** Math.max(0, failures - 1));
  return Math.round(whole * (0.5 + random() / 2));
}
