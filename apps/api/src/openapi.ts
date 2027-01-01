/** OpenAPI 3.1 of the endpoints a caller may call, built from their stored definitions. */
import type { ColumnModel } from '@web-app/model';
import type { Published, PublishedEndpoint } from '@web-app/endpoints';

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

const formats: Readonly<Record<NonNullable<ColumnModel['format']>, Schema>> = {
  email: { format: 'email' },
  url: { format: 'uri' },
  slug: { pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
  phone: { pattern: '^\\+?[0-9 ()-]{5,32}$' },
  color: { pattern: '^#[0-9a-f]{6}$' },
};

function propertyOf(column: ColumnModel): Schema {
  const schema: Schema = {
    ...types[column.type],
    ...(column.length === null ? {} : { maxLength: column.length }),
    ...(column.format === undefined ? {} : formats[column.format]),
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
const pageParameters = [
  { name: 'limit', schema: { type: 'integer', minimum: 1 } },
  { name: 'offset', schema: { type: 'integer', minimum: 0 } },
  {
    name: 'after',
    description: 'Empty for the first page, then the `next` of the page before; not with offset',
    allowEmptyValue: true,
    schema: { type: 'string' },
  },
].map((parameter) => ({ ...parameter, in: 'query', required: false }));

interface Operations {
  readonly list?: Schema;
  readonly item?: Schema;
}

function operationsOf(name: string, published: Published): Operations {
  const { method, columns } = published;
  const uuids = columns.some((column) => column.identity && column.type === 'uuid');
  const id = uuids ? types.uuid : { type: 'integer' };
  const written = columns.filter((column) => !column.identity && column.auto === undefined);
  const common = { tags: [name], security: published.is_public ? [] : [{ token: [] }] };
  const one = {
    ...common,
    parameters: [{ name: 'id', in: 'path', required: true, schema: id }],
  };
  const identified = (description: string) =>
    answer(description, { type: 'object', properties: { id }, required: ['id'] });
  const body = (schema: Schema) => ({ requestBody: { required: true, ...content(schema) } });
  switch (method) {
    case 'get': {
      const records = {
        type: 'object',
        properties: {
          data: { type: 'array', items: objectOf(columns) },
          next: { type: ['string', 'null'] },
        },
        required: ['data'],
      };
      const list = {
        parameters: pageParameters,
        responses: { '200': answer('The records', records) },
      };
      const item = { responses: { '200': answer('The record', objectOf(columns)) } };
      return { list: { get: { ...common, ...list } }, item: { get: { ...one, ...item } } };
    }
    case 'post': {
      // A caller may choose a UUID for a new record; numbers come from the database.
      const created = [...(uuids ? columns.filter((column) => column.identity) : []), ...written];
      const required = written
        .filter((column) => !column.is_nullable && column.default === null)
        .map((column) => column.name);
      const responses = { '201': identified('The id of the new record') };
      return { list: { post: { ...common, ...body(objectOf(created, required)), responses } } };
    }
    case 'patch': {
      const responses = { '200': identified('The id of the record') };
      return { item: { patch: { ...one, ...body(objectOf(written)), responses } } };
    }
    case 'delete':
      return {
        item: { delete: { ...one, responses: { '200': identified('The id of the record') } } },
      };
  }
}

export function openApiOf(endpoints: readonly PublishedEndpoint[]): Schema {
  const paths: Record<string, Schema> = {};
  for (const { name, methods } of endpoints) {
    for (const published of methods) {
      const made = operationsOf(name, published);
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
