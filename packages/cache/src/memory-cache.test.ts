import { expect, it } from 'vitest';
import { MemoryCache } from './memory-cache.ts';

it('keeps a text for its time and no longer', async () => {
  let time = 0;
  const cache = new MemoryCache({ now: () => time });
  await cache.set('a', 'one', 10);
  time = 9_999;
  await expect(cache.get('a')).resolves.toBe('one');
  time = 10_000;
  await expect(cache.get('a')).resolves.toBeUndefined();
});

it('gives a name the same version until it is renewed', async () => {
  const cache = new MemoryCache();
  const before = await cache.version('post');
  const other = await cache.version('user');
  await expect(cache.version('post')).resolves.toBe(before);
  await cache.renew(['post']);
  await expect(cache.version('post')).resolves.not.toBe(before);
  await expect(cache.version('user')).resolves.toBe(other);
});

it('drops what was used longest ago when the texts grow too long', async () => {
  const cache = new MemoryCache({ size: 20 });
  await cache.set('a', '123456789', 10);
  await cache.set('b', '123456789', 10);
  await cache.get('a');
  await cache.set('c', '123456789', 10);
  const kept = await Promise.all(['a', 'b', 'c'].map((key) => cache.get(key)));
  expect(kept.map((value) => value !== undefined)).toEqual([true, false, true]);
});
