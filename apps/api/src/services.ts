import {
  createAuth,
  createCatalog,
  createDefinitionCache,
  createQueries,
  createRoles,
  createSchemaChanges,
  createWriter,
  type Adapter,
  type AuthOptions,
} from '@web-app/core';

export function createServices(adapter: Adapter, options: AuthOptions = { sessionDays: 7 }) {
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
    auth: createAuth(adapter, definitions, options),
    roles: createRoles(adapter, definitions),
    catalog: createCatalog(adapter),
    schema,
    queries: createQueries(adapter, definitions),
    writer: createWriter(adapter, definitions),
  };
}

export type Services = ReturnType<typeof createServices>;
