'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@web-app/ui/components/dialog';
import { useSyncExternalStore } from 'react';
import { SignInForm } from './sign-in-form';
import { renewed, sessionEnded, subscribe } from '../lib/session-renewal';

/** Asks for the password over the page when the session has ended, so nothing typed is lost. */
export function SignInAgain({ email }: { readonly email: string }) {
  const ended = useSyncExternalStore(subscribe, sessionEnded, () => false);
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
