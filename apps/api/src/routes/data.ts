import { everything, SchemaError, ValidationError, type Access, type Target } from '@web-app/core';
import { Router, type Response } from 'express';
import * as z from '@web-app/zod';
import { principalOf } from './auth.ts';
import { bodyOf } from '../http/body.ts';
import { idOf } from '../http/id.ts';
import type { Services } from '../services.ts';

const createBody = z.strictObject({ records: z.array(z.unknown()) });
// The core checks which records are meant; here only the values are set apart.
const updateBody = z.looseObject({ values: z.unknown() });
const object = z.record(z.string(), z.unknown());
const page = z.strictObject({
  limit: z.coerce.number().optional(),
  offset: z.coerce.number().optional(),
});

/** The core refuses anything that is not `{ ids }` or `{ filter }`. */
function targetOf(body: unknown): Target {
  const target = bodyOf(object, body, '{ "ids": [...] } or { "filter": ... }');
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked by the writer
  return target as Target;
}

export function dataRoutes({ queries, writer, roles }: Services): Router {
  const router = Router();

  // Every call to the core below passes this on, or a user would act as the administrator.
  const accessFor = (response: Response): Access => {
    const principal = principalOf(response);
    return principal === undefined ? everything : roles.accessOf(principal.userId);
  };

  router.get('/:table', async (request, response) => {
    const query = page.safeParse(request.query);
    if (!query.success) throw new ValidationError([], 'the query takes limit and offset only');
    response.json({
      data: await queries.find(request.params.table, query.data, accessFor(response)),
    });
  });

  // A query has a body, so it is sent with POST.
  router.post('/:table/query', async (request, response) => {
    const query = bodyOf(object, request.body, 'a query object');
    response.json({ data: await queries.find(request.params.table, query, accessFor(response)) });
  });

  const missing = () => new SchemaError('no record with that id', 'not_found');

  const recordOf = async (table: string, id: number, access: Access) => {
    const query = { filter: { column: 'id', op: 'eq', value: id } };
    const [record] = await queries.find(table, query, access);
    if (record === undefined) throw missing();
    return record;
  };

  router.get('/:table/:id', async (request, response) => {
    const id = idOf(request.params.id);
    response.json(await recordOf(request.params.table, id, accessFor(response)));
  });

  // The body is the new values, as REST clients send them.
  router.patch('/:table/:id', async (request, response) => {
    const { table } = request.params;
    const id = idOf(request.params.id);
    const access = accessFor(response);
    const [changed] = await writer.update(table, { ids: [id] }, request.body, access);
    if (changed === undefined) throw missing();
    // The write is committed, so a caller who cannot read the record is not refused now.
    const record = await recordOf(table, id, access).catch((error: unknown) => {
      if (error instanceof SchemaError) return { ids: [id] };
      throw error;
    });
    response.json(record);
  });

  router.delete('/:table/:id', async (request, response) => {
    const id = idOf(request.params.id);
    const ids = await writer.delete(request.params.table, { ids: [id] }, accessFor(response));
    if (ids.length === 0) throw missing();
    response.json({ ids });
  });

  router.post('/:table', async (request, response) => {
    const { records } = bodyOf(createBody, request.body, '{ "records": [...] }');
    const ids = await writer.create(request.params.table, records, accessFor(response));
    response.status(201).json({ ids });
  });

  router.patch('/:table', async (request, response) => {
    const expected = '{ "ids" or "filter": ..., "values": {...} }';
    const { values, ...target } = bodyOf(updateBody, request.body, expected);
    const ids = await writer.update(
      request.params.table,
      targetOf(target),
      values,
      accessFor(response),
    );
    response.json({ ids });
  });

  router.delete('/:table', async (request, response) => {
    const target = targetOf(request.body);
    response.json({
      ids: await writer.delete(request.params.table, target, accessFor(response)),
    });
  });

  return router;
}
