'use client';

import { createClient } from '@web-app/sdk';
import { renewal } from './session-renewal';

/**
 * Calls go to this app, which adds the session token (lib/forward.ts). A call refused because
 * the session ended, here or elsewhere, waits until the person signed in again and is then
 * repeated (UI7). It was refused before it did anything, so repeating it is safe.
 */
export const api = createClient({
  baseUrl: '/admin/api',
  fetch: async (input, init) => {
    let response = await fetch(input, init);
    while (response.status === 401) {
      await renewal();
      response = await fetch(input, init);
    }
    return response;
  },
});
