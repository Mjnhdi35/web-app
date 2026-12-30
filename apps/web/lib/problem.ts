import { check, z } from '@web-app/validation';

const failure = z.object({ error: z.object({ message: z.string() }) });

/** The message of a refused answer. */
export async function problemOf(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => undefined);
  const known = check(failure, body);
  return known.ok ? known.value.error.message : `the request failed (${String(response.status)})`;
}
