import { redirect } from 'next/navigation';
import { createClient } from './server';

/**
 * Call at the top of every admin server component / action.
 * Redirects to the login page unless the caller has a valid session AND is
 * listed in `public.admins` (checked via the `is_admin()` SQL function, the
 * same check RLS uses). A signed-in account that is not an admin is signed
 * out, so a stray Supabase user can never reach the admin panel.
 */
export async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect('/admin/pieslegties');
  }

  const { data: isAdmin, error: rpcError } = await supabase.rpc('is_admin');
  if (rpcError || isAdmin !== true) {
    await supabase.auth.signOut();
    redirect('/admin/pieslegties?klaida=1');
  }

  return user;
}
