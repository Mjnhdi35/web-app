import { Container } from '@web-app/ui/components/container';
import { Suspense, type ReactNode } from 'react';
import { Providers } from '../../../components/providers';
import { Sidebar } from '../../../components/sidebar';
import { currentAdministrator } from '../../../lib/current-user';

async function Frame({ children }: { readonly children: ReactNode }) {
  const { user } = await currentAdministrator();
  return (
    <Providers email={user.email}>
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-background p-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="md:flex">
        <Sidebar email={user.email} />
        <Container
          render={<main id="content" tabIndex={-1} />}
          className="min-w-0 flex-1 py-6 outline-none md:py-8"
        >
          {children}
        </Container>
      </div>
    </Providers>
  );
}

export default function AppLayout({ children }: { readonly children: ReactNode }) {
  return (
    // What depends on the cookie is rendered for each request and never cached (FN3).
    <Suspense fallback={<p className="p-6">Loading</p>}>
      <Frame>{children}</Frame>
    </Suspense>
  );
}
