import { describe, expect, it } from 'vitest';
import { SingleFlight } from './single-flight.ts';

describe('SingleFlight', () => {
  it('runs the work once for callers that ask together', async () => {
    const flight = new SingleFlight<string, number>();
    let runs = 0;
    const ask = () => flight.run('a', () => Promise.resolve(++runs));

    expect(new Set(await Promise.all(Array.from({ length: 100 }, ask)))).toEqual(new Set([1]));
    await expect(ask()).resolves.toBe(2);
  });

  it('keeps keys apart', async () => {
    const flight = new SingleFlight<string, string>();
    const ask = (key: string) => flight.run(key, () => Promise.resolve(key));

    await expect(Promise.all([ask('a'), ask('b')])).resolves.toEqual(['a', 'b']);
  });

  it.each<[string, () => Promise<number>]>([
    ['rejects', () => Promise.reject(new Error('no'))],
    [
      'throws at once',
      () => {
        throw new Error('no');
      },
    ],
  ])('tells every caller of work that %s, and runs it again for the next', async (_, fail) => {
    const flight = new SingleFlight<string, number>();
    const both = await Promise.allSettled([flight.run('a', fail), flight.run('a', fail)]);

    expect(both.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    await expect(flight.run('a', () => Promise.resolve(1))).resolves.toBe(1);
  });
});
