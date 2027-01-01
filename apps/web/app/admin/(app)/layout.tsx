import { Container } from '@web-app/ui/components/container';
import { Suspense, type ReactNode } from 'react';
import Link from 'next/link';
import { Providers } from '../../../components/providers';
import { currentAdministrator } from '../../../lib/current-user';
import { SignOutButton } from './sign-out-button';

async function Frame({ children }: { readonly children: ReactNode }) {
  const { user } = await currentAdministrator();
  return (
    <>
      <header className="border-b">
        <Container className="flex flex-wrap items-center justify-between gap-2 py-3">
          <nav className="flex flex-wrap items-center gap-4 text-sm">
            <Link href="/admin" className="font-semibold">
              Admin
            </Link>
            <Link href="/admin/model">Data model</Link>
            <Link href="/admin/endpoints">Endpoints</Link>
            <Link href="/admin/users">Users</Link>
            <Link href="/admin/roles">Roles</Link>
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span>{user.email}</span>
            <SignOutButton />
          </div>
        </Container>
      </header>
      <Container render={<main />} className="py-6">
        <Providers email={user.email}>{children}</Providers>
      </Container>
    </>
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
