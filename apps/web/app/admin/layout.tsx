import { appearanceScript } from '@web-app/ui/lib/appearance';
import type { ReactNode } from 'react';

export default function AdminLayout({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: appearanceScript }} />
      {children}
    </>
  );
}
