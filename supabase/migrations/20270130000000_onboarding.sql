-- Onboarding: the welcome dialog a User sees once, the first time they open the app after an
-- admin approves them (Staff or Student account).
--
-- profiles.onboarded_at is null until the User finishes or skips the dialog. Users approved
-- before onboarding existed are marked as onboarded now, so only new approvals see it.
-- ─────────────────────────────────────────────────────────────

alter table public.profiles add column onboarded_at timestamptz;

update public.profiles set onboarded_at = now() where role <> 'pending';

-- finish_onboarding() marks the caller as onboarded. Users can't update their own profile row
-- (only admins can), so this is the one change a User makes to it themselves. Calling it again
-- keeps the first time, and a pending User's call changes nothing, so they still see the dialog
-- once approved.
create function public.finish_onboarding()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
     set onboarded_at = now()
   where id = (select auth.uid())
     and role <> 'pending'
     and onboarded_at is null;
$$;

revoke execute on function public.finish_onboarding() from public, anon;
grant execute on function public.finish_onboarding() to authenticated;
