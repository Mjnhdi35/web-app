'use client';

import { Button } from '@web-app/ui/components/button';
import { Icon } from '@web-app/ui/components/icon';

export function SignOutButton() {
  async function signOut() {
    await fetch('/admin/session', { method: 'DELETE' });
    window.location.assign('/admin/sign-in');
  }
  return (
    <Button variant="ghost" className="justify-start" onClick={() => void signOut()}>
      <Icon name="leave" />
      Sign out
    </Button>
  );
}
