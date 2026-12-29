'use client';

import { createClient } from '@web-app/sdk';

/**
 * Calls go to this app, which adds the session token (lib/forward.ts). A session that
 * ended, here or elsewhere, leads to sign-in (UI7).
 */
export const api = createClient({
  baseUrl: '/api',
  fetch: async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 401) window.location.assign('/sign-in');
    return response;
  },
});
