import { describe, expect, it } from 'vitest';
import { UsersModel } from '../identity/user.ts';
import { ModelService } from '../records/model.ts';
import { Registry } from '../records/registry.ts';
import type { WriteEvent } from '../records/write.ts';
import { modelsModule } from './modules.ts';

describe('Registry', () => {
  it('serves a table with ModelService unless a class is registered for it', () => {
    const registry = new Registry();
    registry.model('sys_users', UsersModel);

    expect(registry.classFor('order')).toBe(ModelService);
    expect(registry.classFor('sys_users')).toBe(UsersModel);
  });

  it('refuses a second class for one table', () => {
    const registry = new Registry();
    registry.model('order', ModelService);

    expect(() => {
      registry.model('order', ModelService);
    }).toThrow('order has a model class already');
  });

  it('runs the hooks of a table in the order they were registered', async () => {
    const registry = new Registry();
    const seen: string[] = [];
    const appending = (letter: string) => ({
      beforeCreate: ({ values }: WriteEvent) => {
        seen.push(letter);
        return { title: `${String(values?.['title'])}${letter}` };
      },
    });
    const hooks = registry.writeHooks({});
    // Registered after the hooks were taken, as modules do at start.
    registry.hooks('note', appending('a'));
    registry.hooks('note', appending('b'));

    const event = { table: 'note', action: 'create', values: { title: '-' } } as const;
    await expect(hooks.before?.(event)).resolves.toEqual({ title: '-ab' });
    await expect(hooks.before?.({ ...event, table: 'order' })).resolves.toBeUndefined();
    await expect(hooks.before?.({ ...event, action: 'update' })).resolves.toBeUndefined();
    expect(seen).toEqual(['a', 'b']);
  });

  it('refuses hooks on a system table, which would never all run', () => {
    expect(() => {
      new Registry().hooks('sys_users', {});
    }).toThrow('sys_users takes no hooks');
  });

  it('gets the class of the users from the models module', () => {
    const registry = new Registry();
    modelsModule({ get: () => Promise.resolve(undefined), clear: () => undefined }).register?.(
      registry,
    );

    expect(registry.classFor('sys_users')).toBe(UsersModel);
  });
});
