'use client';

import { createClient } from '@web-app/sdk';

/** Calls go to this app, which adds the session token (lib/forward.ts). */
export const api = createClient({ baseUrl: '/api' });
