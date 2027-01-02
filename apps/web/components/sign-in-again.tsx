'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@web-app/ui/components/dialog';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { SignInForm } from './sign-in-form';
import { onSignInElsewhere, renewed, sessionEnded, subscribe } from '../lib/session-renewal';

/** Asks for the password over the page when the session has ended, so nothing typed is lost. */
export function SignInAgain({ email }: { readonly email: string }) {
  const ended = useSyncExternalStore(subscribe, sessionEnded, () => false);
  const [other, setOther] = useState<string>();
  useEffect(
    () =>
      onSignInElsewhere((address) => {
        // Addresses are compared as the API does, without regard to case.
        const same = address.toLowerCase() === email.toLowerCase();
        setOther(same ? undefined : address);
        if (same) renewed();
      }),
    [email],
  );
  if (other !== undefined) {
    return (
      <Dialog open>
        <DialogContent>
          <DialogTitle>Another account signed in</DialogTitle>
          <DialogDescription>
            {other} signed in in another tab, so this page would now act as that account. Sign in
            there as {email} again to go on here; what you typed is still here.
          </DialogDescription>
          <a className="underline" href="/admin">
            Go on as {other}
          </a>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open={ended}>
      <DialogContent>
        <DialogTitle>Your session has ended</DialogTitle>
        <DialogDescription>Sign in again to go on. What you typed is still here.</DialogDescription>
        <SignInForm email={email} onSignedIn={renewed} />
        <a className="underline" href="/admin/sign-in">
          Use another account
        </a>
      </DialogContent>
    </Dialog>
  );
}
