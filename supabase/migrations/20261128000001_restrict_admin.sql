-- ============================================================
-- Restrict admin rights to an explicit allowlist.
--
-- Until now every `authenticated` user was treated as the admin. That is only
-- safe while public sign-up is disabled in Supabase Auth; if sign-up is ever
-- (re-)enabled, anyone with the public anon key could register and gain full
-- write access. This migration makes admin rights depend on membership in
-- `public.admins`, so a stray account gets nothing beyond anon access.
--
-- BEFORE RUNNING: replace the e-mail below with the school's admin login.
-- The migration aborts if no admin row ends up in the table, so it can never
-- lock the admin out.
-- ============================================================

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- No policies: neither anon nor authenticated can read or modify this table
-- via the API. Manage it from the Supabase SQL editor only.

insert into public.admins (user_id)
select id from auth.users
where lower(email) = lower('REPLACE_WITH_ADMIN_EMAIL')
on conflict do nothing;

do $$
begin
  if not exists (select 1 from public.admins) then
    raise exception
      'public.admins is empty: set the admin e-mail in this migration before running it';
  end if;
end $$;

-- SECURITY DEFINER so policies can consult `admins` despite its RLS.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Rewrite every "admin …" policy granted to `authenticated` so it requires
-- is_admin() instead of `true`. Iterating pg_policies keeps this in step with
-- whatever admin policies exist today (news, achievements, gallery_*,
-- documents, program_documents, pages).
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public'
      and policyname like 'admin %'
      and 'authenticated' = any (roles)
  loop
    if p.cmd = 'INSERT' then
      execute format(
        'alter policy %I on public.%I with check (public.is_admin())',
        p.policyname, p.tablename);
    elsif p.cmd = 'UPDATE' or p.cmd = 'ALL' then
      execute format(
        'alter policy %I on public.%I using (public.is_admin()) with check (public.is_admin())',
        p.policyname, p.tablename);
    else -- SELECT, DELETE
      execute format(
        'alter policy %I on public.%I using (public.is_admin())',
        p.policyname, p.tablename);
    end if;
  end loop;
end $$;
