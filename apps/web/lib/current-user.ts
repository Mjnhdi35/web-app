import { ApiError } from '@web-app/sdk';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiAs, SESSION_COOKIE } from './session';

/** The signed-in administrator and the client that acts for them, or the sign-in page. */
export async function currentAdministrator() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token === undefined) redirect('/admin/sign-in');
  const api = apiAs(token);
  const user = await api.auth.me().catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) return undefined;
    throw error;
  });
  if (user?.is_administrator !== true) redirect('/admin/sign-in');
  return { user, api };
}
