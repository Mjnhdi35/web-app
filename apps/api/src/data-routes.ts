import { SchemaError, ValidationError, type Target } from '@web-app/core';
import { Router } from 'express';
import * as z from 'zod';
import { bodyOf } from './body.ts';
import type { Services } from './services.ts';

const createBody = z.strictObject({ records: z.array(z.unknown()) });
// The core checks which records are meant; here only the values are set apart.
const updateBody = z.looseObject({ values: z.unknown() });
const object = z.record(z.string(), z.unknown());
const page = z.strictObject({
  limit: z.coerce.number().optional(),
  offset: z.coerce.number().optional(),
});

function idOf(value: string): number {
  if (!/^\d{1,15}$/.test(value)) throw new ValidationError([], 'the id is a number');
  return Number(value);
}

/** The core refuses anything that is not `{ ids }` or `{ filter }`. */
function targetOf(body: unknown): Target {
  const target = bodyOf(object, body, '{ "ids": [...] } or { "filter": ... }');
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked by the writer
  return target as Target;
}

export function dataRoutes({ queries, writer }: Services): Router {
  const router = Router();

  router.get('/:table', async (request, response) => {
    const query = page.safeParse(request.query);
    if (!query.success) throw new ValidationError([], 'the query takes limit and offset only');
    response.json({ data: await queries.find(request.params.table, query.data) });
  });

  // A query has a body, so it is sent with POST.
  router.post('/:table/query', async (request, response) => {
    const query = bodyOf(object, request.body, 'a query object');
    response.json({ data: await queries.find(request.params.table, query) });
  });

  const missing = () => new SchemaError('no record with that id', 'not_found');

  const recordOf = async (table: string, id: number) => {
    const [record] = await queries.find(table, { filter: { column: 'id', op: 'eq', value: id } });
    if (record === undefined) throw missing();
    return record;
  };

  router.get('/:table/:id', async (request, response) => {
    response.json(await recordOf(request.params.table, idOf(request.params.id)));
  });

  // The body is the new values, as REST clients send them.
  router.patch('/:table/:id', async (request, response) => {
    const { table } = request.params;
    const id = idOf(request.params.id);
    const [changed] = await writer.update(table, { ids: [id] }, request.body);
    if (changed === undefined) throw missing();
    response.json(await recordOf(table, id));
  });

  router.delete('/:table/:id', async (request, response) => {
    const id = idOf(request.params.id);
    const ids = await writer.delete(request.params.table, { ids: [id] });
    if (ids.length === 0) throw missing();
    response.json({ ids });
  });

  router.post('/:table', async (request, response) => {
    const { records } = bodyOf(createBody, request.body, '{ "records": [...] }');
    response.status(201).json({ ids: await writer.create(request.params.table, records) });
  });

  router.patch('/:table', async (request, response) => {
    const expected = '{ "ids" or "filter": ..., "values": {...} }';
    const { values, ...target } = bodyOf(updateBody, request.body, expected);
    const ids = await writer.update(request.params.table, targetOf(target), values);
    response.json({ ids });
  });

  router.delete('/:table', async (request, response) => {
    response.json({ ids: await writer.delete(request.params.table, targetOf(request.body)) });
  });

  return router;
}
