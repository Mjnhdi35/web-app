'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { SignInAgain } from './sign-in-again';

export function Providers({
  email,
  children,
}: {
  /** Of the signed-in person. */
  readonly email: string;
  readonly children: ReactNode;
}) {
  // A refusal does not change by asking again.
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <SignInAgain email={email} />
    </QueryClientProvider>
  );
}
