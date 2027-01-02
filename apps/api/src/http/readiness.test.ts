import { describe, expect, it } from 'vitest';
import { Readiness } from './readiness.ts';

describe('Readiness', () => {
  const setup = () => {
    const state = { time: 0, up: true, asked: 0 };
    const readiness = new Readiness(
      () => {
        state.asked += 1;
        return state.up ? Promise.resolve() : Promise.reject(new Error('away'));
      },
      () => state.time,
    );
    const later = () => {
      state.time += 1000;
      return readiness.ready();
    };
    return { state, readiness, later };
  };

  it('asks the database once for many questions', async () => {
    const { state, readiness } = setup();
    await expect(
      Promise.all(Array.from({ length: 20 }, () => readiness.ready())),
    ).resolves.not.toContain(false);
    await readiness.ready();
    expect(state.asked).toBe(1);
  });

  it('is not ready after three misses in a row, and ready again with the first answer', async () => {
    const { state, later } = setup();
    state.up = false;
    expect([await later(), await later(), await later()]).toEqual([true, true, false]);
    state.up = true;
    await expect(later()).resolves.toBe(true);
    state.up = false;
    await expect(later()).resolves.toBe(true);
  });

  it('is not ready as soon as it stops', async () => {
    const { readiness, later } = setup();
    readiness.stop();
    await expect(readiness.ready()).resolves.toBe(false);
    await expect(later()).resolves.toBe(false);
  });
});
