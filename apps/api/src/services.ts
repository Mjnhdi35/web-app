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
  return {
    catalog: createCatalog(adapter),
    schema: createSchemaChanges(adapter),
    queries: createQueries(adapter, definitions),
    writer: createWriter(adapter, definitions),
  };
}

export type Services = ReturnType<typeof createServices>;
