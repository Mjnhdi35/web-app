'use client';

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@web-app/sdk';
import { useState, type ReactNode } from 'react';

// A session that ended, here or elsewhere, leads to sign-in (UI7).
function signInWhenRefused(error: Error) {
  if (error instanceof ApiError && error.status === 401) window.location.assign('/sign-in');
}

export function Providers({ children }: { readonly children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError: signInWhenRefused }),
        mutationCache: new MutationCache({ onError: signInWhenRefused }),
        // A refusal does not change by asking again.
        defaultOptions: { queries: { retry: false } },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
