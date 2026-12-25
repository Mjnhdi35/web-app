import {
  createCatalog,
  createDefinitionCache,
  createQueries,
  createSchemaChanges,
  createWriter,
  type Adapter,
} from '@web-app/core';

export function createServices(adapter: Adapter) {
  const definitions = createDefinitionCache(adapter);
  const changes = createSchemaChanges(adapter);
  const schema: typeof changes = {
    plan: (wanted) => changes.plan(wanted),
    async apply(plan, options) {
      const applied = await changes.apply(plan, options);
      definitions.clear();
      return applied;
    },
  };
  return {
    catalog: createCatalog(adapter),
    schema,
    queries: createQueries(adapter, definitions),
    writer: createWriter(adapter, definitions),
  };
}

export type Services = ReturnType<typeof createServices>;
