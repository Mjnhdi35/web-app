'use client';

import { Button } from '@web-app/ui/components/button';
import { Input } from '@web-app/ui/components/input';
import { Label } from '@web-app/ui/components/label';
import { Problem } from '@web-app/ui/components/page';
import { useId, useState, type SyntheticEvent } from 'react';
import { problemOf } from '../lib/problem';
import { announceSignIn } from '../lib/session-renewal';

export function SignInForm({
  email,
  onSignedIn,
}: {
  /** Set when the same person signs in again; another account would act on their page. */
  readonly email?: string;
  /** The start page opens without it. */
  readonly onSignedIn?: () => void;
}) {
  const id = useId();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function signIn(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const given = new FormData(event.currentTarget);
    try {
      const response = await fetch('/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: given.get('email'), password: given.get('password') }),
      });
      if (response.ok) {
        const address = given.get('email');
        if (typeof address === 'string') announceSignIn(address);
        if (onSignedIn !== undefined) {
          onSignedIn();
          return;
        }
        // A full load, so nothing of an earlier session stays in memory.
        window.location.assign('/admin');
        return;
      }
      setProblem(await problemOf(response));
    } catch {
      setProblem('the admin server did not answer');
    }
    setBusy(false);
  }

  return (
    // `post` keeps the password out of the address if the script has not loaded.
    <form method="post" onSubmit={(event) => void signIn(event)} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor={`${id}email`}>Email</Label>
        <Input
          id={`${id}email`}
          name="email"
          type="email"
          autoComplete="username"
          required
          readOnly={email !== undefined}
          defaultValue={email}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}password`}>Password</Label>
        <Input
          id={`${id}password`}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {problem !== undefined && <Problem>{problem}</Problem>}
      <Button type="submit" disabled={busy}>
        Sign in
      </Button>
    </form>
  );
}
