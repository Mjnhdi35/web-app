/** What signing in and managing users both need. */
import { createHash, randomBytes } from 'node:crypto';
import { z } from '@web-app/validation';

export const email = z.email().max(254).toLowerCase();
export const password = z.string().min(8).max(1024);

/** A token is shown once: only its digest is stored. */
export interface Issued {
  readonly token: string;
  readonly expiresAt: string | null;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const digestOf = (token: string) => createHash('sha256').update(token).digest('hex');
