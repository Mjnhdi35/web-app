import { expect, it, vi } from 'vitest';
import { renewal, renewed, sessionEnded, subscribe } from './session-renewal.ts';

it('asks once for several refused calls and lets all of them go on', async () => {
  const listener = vi.fn();
  const unsubscribe = subscribe(listener);

  const calls = Promise.all([renewal(), renewal()]);
  expect(sessionEnded()).toBe(true);
  expect(listener).toHaveBeenCalledTimes(1);

  renewed();
  await calls;
  expect(sessionEnded()).toBe(false);
  expect(listener).toHaveBeenCalledTimes(2);

  unsubscribe();
  const next = renewal();
  expect(listener).toHaveBeenCalledTimes(2);
  renewed();
  await next;
});
