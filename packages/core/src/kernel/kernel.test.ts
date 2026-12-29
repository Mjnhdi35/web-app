import { describe, expect, it } from 'vitest';
import { Kernel, type Module } from './kernel.ts';

function recording() {
  const calls: string[] = [];
  const module = (name: string, needs: readonly string[] = [], failure?: Error): Module => ({
    name,
    needs,
    bootstrap: () => {
      calls.push(`start ${name}`);
      return failure === undefined ? Promise.resolve() : Promise.reject(failure);
    },
    destroy: () => {
      calls.push(`stop ${name}`);
      return Promise.resolve();
    },
  });
  return { calls, module };
}

describe('Kernel', () => {
  it('starts each module after what it needs, and stops in reverse', async () => {
    const { calls, module } = recording();
    const kernel = new Kernel()
      .use(module('routes', ['models']))
      .use(module('database'))
      .use(module('models', ['database']));

    await kernel.start();
    await kernel.stop();

    expect(calls).toEqual([
      'start database',
      'start models',
      'start routes',
      'stop routes',
      'stop models',
      'stop database',
    ]);
  });

  it('lets every module register, in order, before the first one starts', async () => {
    const { calls, module } = recording();
    const registering = (name: string, needs: string[] = []): Module => ({
      ...module(name, needs),
      register: (registry) => {
        expect(registry).toBe(kernel.registry);
        calls.push(`register ${name}`);
      },
    });
    const kernel = new Kernel()
      .use(registering('models', ['database']))
      .use(registering('database'));

    await kernel.start();

    expect(calls).toEqual([
      'register database',
      'register models',
      'start database',
      'start models',
    ]);
  });

  it('releases every module once, started or not', async () => {
    const { calls, module } = recording();
    const kernel = new Kernel().use(module('database'));

    await kernel.stop();
    await kernel.stop();

    expect(calls).toEqual(['stop database']);
  });

  it('stops everything and reports the failure when a module cannot start', async () => {
    const { calls, module } = recording();
    const failure = new Error('no database');
    const kernel = new Kernel()
      .use(module('database', [], failure))
      .use(module('models', ['database']));

    await expect(kernel.start()).rejects.toBe(failure);

    expect(calls).toEqual(['start database', 'stop models', 'stop database']);
  });

  it('refuses a name used twice', () => {
    const { module } = recording();
    const kernel = new Kernel().use(module('database'));

    expect(() => kernel.use(module('database'))).toThrow('database is added twice');
  });

  it.each<[string, [string, string[]][], string]>([
    ['a missing module', [['models', ['database']]], 'models needs database'],
    [
      'a cycle',
      [
        ['a', ['b']],
        ['b', ['a']],
      ],
      'a -> b -> a',
    ],
  ])('refuses to start with %s, before starting any', async (_case, modules, message) => {
    const { calls, module } = recording();
    const kernel = new Kernel().use(module('first'));
    for (const [name, needs] of modules) kernel.use(module(name, needs));

    await expect(kernel.start()).rejects.toThrow(message);

    expect(calls.filter((call) => call.startsWith('start'))).toEqual([]);
  });

  it('starts only once, and takes no module after that', async () => {
    const { module } = recording();
    const kernel = new Kernel().use(module('database'));
    await kernel.start();

    await expect(kernel.start()).rejects.toThrow('already');
    expect(() => kernel.use(module('models'))).toThrow('already');
  });
});
