// What the public pages show comes from one public endpoint, read without a token. Nothing is
// kept here: the API keeps its answers and, unlike these pages, knows when they change.
import { ApiError, createClient, type Row } from '@web-app/sdk';
import { siteConfig } from './site-config';

export const PAGE_SIZE = 10;

function content() {
  const { apiUrl, endpoint } = siteConfig();
  return createClient({ baseUrl: apiUrl }).endpoint(endpoint);
}

export function listContent(page: number): Promise<Row[]> {
  return content().list({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
}

/** `null` when there is no such record. */
export function getContent(id: string | number): Promise<Row | null> {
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
