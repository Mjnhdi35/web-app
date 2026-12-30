import { Container } from '@web-app/ui/components/container';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Example site' };

/** The public pages: no sign-in, and nothing of the admin around them. */
export default function SiteLayout({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <header className="border-b">
        <Container className="flex items-center gap-4 py-3 text-sm">
          <Link href="/site" className="font-semibold">
            Example site
          </Link>
          <Link href="/site/list/1">Content</Link>
        </Container>
      </header>
      <Container render={<main />} className="py-6">
        {children}
      </Container>
    </>
  );
}
