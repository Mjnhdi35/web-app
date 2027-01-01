// What the public pages show comes from one public endpoint, read without a token. An answer
// is kept and read again at most once a minute; a failed read is not kept.
import { ApiError, createClient, type Row } from '@web-app/sdk';
import { cacheLife } from 'next/cache';
import { siteConfig } from './site-config';

export const PAGE_SIZE = 10;

function content() {
  const { apiUrl, endpoint } = siteConfig();
  return createClient({ baseUrl: apiUrl }).endpoint(endpoint);
}

export async function listContent(page: number): Promise<Row[]> {
  'use cache';
  cacheLife('minutes');
  return content().list({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
}

/** `null` when there is no such record. */
export async function getContent(id: string | number): Promise<Row | null> {
  'use cache';
  cacheLife('minutes');
  // Caught here: an error loses its class on the way out of a cached function.
  return content()
    .get(id)
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    });
}

/** A path segment that is a positive whole number, or undefined. */
export function positive(text: string): number | undefined {
  const value = Number(text);
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(value) ? value : undefined;
}

export const titleOf = (row: Row) =>
  typeof row['title'] === 'string' && row['title'] !== ''
    ? row['title']
    : `Record ${String(row['id'])}`;

export const textOf = (value: unknown) =>
  typeof value === 'string' ? value : value === null ? '' : JSON.stringify(value);
