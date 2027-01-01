import { SchemaError, ValidationError } from '@web-app/model';
import type { RecordId } from '@web-app/database';
import type { Caller } from '@web-app/access';
import type { Page, Target } from '@web-app/records';
import { Router } from 'express';
import { check, z } from '@web-app/validation';
import { callerOf } from './auth.ts';
import { bodyOf } from '../http/body.ts';
import { recordIdOf } from '../http/id.ts';
import { afterText } from '../http/query.ts';
import type { Services } from '../services.ts';

const createBody = z.strictObject({ records: z.array(z.unknown()) });
// The core checks which records are meant; here only the values are set apart.
const updateBody = z.looseObject({ values: z.unknown() });
const object = z.record(z.string(), z.unknown());
const page = z.strictObject({
  limit: z.coerce.number().optional(),
  offset: z.coerce.number().optional(),
  after: afterText,
  total: z.enum(['true', 'false']).optional(),
});

/** The core refuses anything that is not `{ ids }` or `{ filter }`. */
function targetOf(body: unknown): Target {
  const target = bodyOf(object, body, '{ "ids": [...] } or { "filter": ... }');
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked by the writer
  return target as Target;
}

const answerOf = ({ records, total, next }: Page) => ({ data: records, total, next });

export function dataRoutes({ records }: Services): Router {
  const router = Router();

  router.get('/:table', async (request, response) => {
    const query = check(page, request.query);
    if (!query.ok) {
      throw new ValidationError([], 'the query takes limit, offset, after and total=true only');
    }
    const found = await records.page(callerOf(response), request.params.table, {
      ...query.value,
      total: query.value.total === 'true',
    });
    response.json(answerOf(found));
  });

  // A query has a body, so it is sent with POST.
  router.post('/:table/query', async (request, response) => {
    const query = bodyOf(object, request.body, 'a query object');
    const found = await records.page(callerOf(response), request.params.table, query);
    response.json(answerOf(found));
  });

  router.post('/:table', async (request, response) => {
    const body = bodyOf(createBody, request.body, '{ "records": [...] }');
    const key = request.headers['idempotency-key'];
    const ids = await records.create(callerOf(response), request.params.table, body.records, key);
    response.status(201).json({ ids });
  });

  router.patch('/:table', async (request, response) => {
    const expected = '{ "ids" or "filter": ..., "values": {...} }';
    const { values, ...target } = bodyOf(updateBody, request.body, expected);
    const ids = await records.update(
      callerOf(response),
      request.params.table,
      targetOf(target),
      values,
    );
    response.json({ ids });
  });

  router.delete('/:table', async (request, response) => {
    const target = targetOf(request.body);
    response.json({ ids: await records.delete(callerOf(response), request.params.table, target) });
  });

  oneRecord(router, records);
  return router;
}

function oneRecord(router: Router, records: Services['records']): void {
  const missing = () => new SchemaError('no record with that id', 'not_found');

  router.get('/:table/:id', async (request, response) => {
    const id = recordIdOf(request.params.id);
    response.json(await records.get(callerOf(response), request.params.table, id));
  });

  /** The write is committed, so a caller who cannot read the record is not refused now. */
  const written = (caller: Caller, table: string, id: RecordId) =>
    records.get(caller, table, id).catch((error: unknown) => {
      if (error instanceof SchemaError) return { ids: [id] };
      throw error;
    });

  // The body is the new values, as REST clients send them.
  router.patch('/:table/:id', async (request, response) => {
    const { table } = request.params;
    const id = recordIdOf(request.params.id);
    const caller = callerOf(response);
    const [changed] = await records.update(caller, table, { ids: [id] }, request.body);
    if (changed === undefined) throw missing();
    response.json(await written(caller, table, id));
  });

  router.delete('/:table/:id', async (request, response) => {
    const id = recordIdOf(request.params.id);
    const ids = await records.delete(callerOf(response), request.params.table, { ids: [id] });
    if (ids.length === 0) throw missing();
    response.json({ ids });
  });
}
