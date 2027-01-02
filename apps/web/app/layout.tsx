import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: 'Admin' };

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    // The admin marks it with the chosen look before React arrives.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
