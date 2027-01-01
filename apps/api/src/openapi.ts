/** OpenAPI 3.1 of the endpoints a caller may call, built from their stored definitions. */
import type { ColumnModel, Published, PublishedEndpoint } from '@web-app/core';

type Schema = Record<string, unknown>;

const types: Readonly<Record<ColumnModel['type'], Schema>> = {
  integer: { type: 'integer', format: 'int32' },
  // A value past what a double holds is sent and returned as text.
  bigint: { type: 'string', pattern: '^-?\\d+$' },
  decimal: { type: 'string', pattern: '^-?\\d+(\\.\\d+)?$' },
  float: { type: 'number' },
  string: { type: 'string' },
  text: { type: 'string' },
  boolean: { type: 'boolean' },
  date: { type: 'string', format: 'date' },
  datetime: { type: 'string', format: 'date-time' },
  time: { type: 'string', format: 'time' },
  uuid: { type: 'string', format: 'uuid' },
  json: {},
};

function propertyOf(column: ColumnModel): Schema {
  const schema: Schema = {
    ...types[column.type],
    ...(column.length === null ? {} : { maxLength: column.length }),
    ...(column.format === 'email' ? { format: 'email' } : {}),
    ...(column.format === 'slug' ? { pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' } : {}),
    ...(column.choices === undefined ? {} : { enum: column.choices }),
    ...(column.label === undefined ? {} : { title: column.label }),
    ...(column.description === undefined ? {} : { description: column.description }),
  };
  if (!column.is_nullable || column.type === 'json') return schema;
  return {
    ...schema,
    type: [schema['type'], 'null'],
    ...(column.choices === undefined ? {} : { enum: [...column.choices, null] }),
  };
}

/** `required` lists what a new record cannot do without; none for a change or an answer. */
function objectOf(columns: readonly ColumnModel[], required: readonly string[] = []): Schema {
  return {
    type: 'object',
    properties: Object.fromEntries(columns.map((column) => [column.name, propertyOf(column)])),
    ...(required.length === 0 ? {} : { required }),
    additionalProperties: false,
  };
}

const content = (schema: Schema) => ({ content: { 'application/json': { schema } } });
const answer = (description: string, schema: Schema) => ({ description, ...content(schema) });
const pageParameters = ['limit', 'offset'].map((name) => ({
  name,
  in: 'query',
  required: false,
  schema: { type: 'integer', minimum: name === 'limit' ? 1 : 0 },
}));

function operationsOf(name: string, published: Published) {
  const { method, columns } = published;
  const uuids = columns.some((column) => column.identity && column.type === 'uuid');
  const id = uuids ? types.uuid : { type: 'integer' };
  const identified = { type: 'object', properties: { id }, required: ['id'] };
  const written = columns.filter((column) => !column.identity && column.auto === undefined);
  const security = published.is_public ? [] : [{ token: [] }];
  const common = { tags: [name], security };
  const one = [{ name: 'id', in: 'path', required: true, schema: id }];
  switch (method) {
    case 'get':
      return {
        list: {
          get: {
            ...common,
            parameters: pageParameters,
            responses: {
              '200': answer('The records', {
                type: 'object',
                properties: { data: { type: 'array', items: objectOf(columns) } },
                required: ['data'],
              }),
            },
          },
        },
        item: {
          get: {
            ...common,
            parameters: one,
            responses: { '200': answer('The record', objectOf(columns)) },
          },
        },
      };
    case 'post': {
      // A caller may choose a UUID for a new record; numbers come from the database.
      const created = [...(uuids ? columns.filter((column) => column.identity) : []), ...written];
      const required = written
        .filter((column) => !column.is_nullable && column.default === null)
        .map((column) => column.name);
      return {
        list: {
          post: {
            ...common,
            requestBody: { required: true, ...content(objectOf(created, required)) },
            responses: { '201': answer('The id of the new record', identified) },
          },
        },
      };
    }
    case 'patch':
      return {
        item: {
          patch: {
            ...common,
            parameters: one,
            requestBody: { required: true, ...content(objectOf(written)) },
            responses: { '200': answer('The id of the record', identified) },
          },
        },
      };
    case 'delete':
      return {
        item: {
          delete: {
            ...common,
            parameters: one,
            responses: { '200': answer('The id of the record', identified) },
          },
        },
      };
  }
}

export function openApiOf(endpoints: readonly PublishedEndpoint[]): Schema {
  const paths: Record<string, Schema> = {};
  for (const { name, methods } of endpoints) {
    for (const published of methods) {
      const made: { list?: Schema; item?: Schema } = operationsOf(name, published);
      if (made.list !== undefined) {
        paths[`/api/${name}`] = { ...paths[`/api/${name}`], ...made.list };
      }
      if (made.item !== undefined) {
        paths[`/api/${name}/{id}`] = { ...paths[`/api/${name}/{id}`], ...made.item };
      }
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Endpoints', version: '1' },
    tags: endpoints.map(({ name, description }) => ({
      name,
      ...(description === undefined ? {} : { description }),
    })),
    components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
    paths,
  };
}
