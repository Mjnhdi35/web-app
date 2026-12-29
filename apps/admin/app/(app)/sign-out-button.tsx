'use client';

import { Button } from '@web-app/ui/components/button';

export function SignOutButton() {
  async function signOut() {
    await fetch('/session', { method: 'DELETE' });
    window.location.assign('/sign-in');
  }
  return (
    <Button variant="outline" onClick={() => void signOut()}>
      Sign out
    </Button>
  );
}
