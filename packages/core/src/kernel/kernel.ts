/** The life cycle of the parts of the program (ADR 0015). */
import { Registry } from '../records/registry.ts';

export interface Module {
  readonly name: string;
  /** The modules that must have started before this one. */
  readonly needs?: readonly string[];
  /** Adds what the module brings. It may not reach the database. */
  register?(registry: Registry): void;
  bootstrap?(): Promise<void>;
  /** Releases what the module holds, so it is also called when the module never started. */
  destroy?(): Promise<void>;
}

/** Every module after all that it needs; otherwise in the order they were added. */
function inOrder(modules: ReadonlyMap<string, Module>): Module[] {
  const ordered = new Set<Module>();
  const visit = (module: Module, path: readonly string[]) => {
    if (ordered.has(module)) return;
    const trail = [...path, module.name];
    if (path.includes(module.name)) {
      throw new Error(`modules need each other: ${trail.join(' -> ')}`);
    }
    for (const name of module.needs ?? []) {
      const needed = modules.get(name);
      if (needed === undefined) {
        throw new Error(`${module.name} needs ${name}, which is not added`);
      }
      visit(needed, trail);
    }
    ordered.add(module);
  };
  for (const module of modules.values()) visit(module, []);
  return [...ordered];
}

export class Kernel {
  readonly registry = new Registry();
  readonly #modules = new Map<string, Module>();
  #started = false;
  #stopping: Promise<void> | undefined;

  use(module: Module): this {
    this.#refuseStarted();
    if (this.#modules.has(module.name)) throw new Error(`${module.name} is added twice`);
    this.#modules.set(module.name, module);
    return this;
  }

  /** One module at a time. A failure stops all of them and is passed on. */
  async start(): Promise<void> {
    this.#refuseStarted();
    const ordered = inOrder(this.#modules);
    this.#started = true;
    try {
      for (const module of ordered) module.register?.(this.registry);
      for (const module of ordered) await module.bootstrap?.();
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  stop(): Promise<void> {
    this.#stopping ??= this.#destroy();
    return this.#stopping;
  }

  async #destroy(): Promise<void> {
    for (const module of inOrder(this.#modules).toReversed()) await module.destroy?.();
  }

  #refuseStarted(): void {
    if (this.#started) throw new Error('the kernel has already started');
  }
}
