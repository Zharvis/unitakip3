-- Core Notifications: push_subscriptions and notification_preferences (ADR 0005).
-- No audit triggers: subscriptions and preferences stay out of History.

create table public.push_subscriptions (
  id         bigint primary key generated always as identity,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (length(btrim(endpoint)) > 0),
  p256dh     text not null check (length(btrim(p256dh)) > 0),
  auth       text not null check (length(btrim(auth)) > 0),
  locale     text not null check (length(btrim(locale)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

create table public.notification_preferences (
  user_id      uuid not null references public.profiles (id) on delete cascade,
  module       text not null check (length(btrim(module)) > 0),
  kind         text not null check (length(btrim(kind)) > 0),
  push_enabled boolean not null,
  primary key (user_id, module, kind)
);

-- ─────────────────────────────────────────────────────────────
-- RLS: active Users (staff/admin or student with an active linked Student) can read, insert,
-- update, and delete only their own rows.
-- ─────────────────────────────────────────────────────────────
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create policy "own push_subscriptions select" on public.push_subscriptions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own push_subscriptions insert" on public.push_subscriptions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own push_subscriptions update" on public.push_subscriptions
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  )
  with check (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own push_subscriptions delete" on public.push_subscriptions
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon, authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;

create policy "own notification_preferences select" on public.notification_preferences
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own notification_preferences insert" on public.notification_preferences
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own notification_preferences update" on public.notification_preferences
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  )
  with check (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own notification_preferences delete" on public.notification_preferences
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

-- ─────────────────────────────────────────────────────────────
-- Scoped upsert for push_subscriptions: allows re-registering an existing endpoint under a new
-- signed-in active User (shared-device ownership transfer) without exposing another User's row.
-- ─────────────────────────────────────────────────────────────
create function public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh   text,
  p_auth     text,
  p_locale   text
)
returns public.push_subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.push_subscriptions;
begin
  if v_uid is null or not (public.is_staff() or public.current_student_id() is not null) then
    raise exception 'Active app access is required to manage push subscriptions.'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, locale)
  values (v_uid, p_endpoint, p_p256dh, p_auth, p_locale)
  on conflict (endpoint) do update
    set user_id    = v_uid,
        p256dh     = excluded.p256dh,
        auth       = excluded.auth,
        locale     = excluded.locale,
        updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.upsert_push_subscription(text, text, text, text)
  from public, anon;
grant execute on function public.upsert_push_subscription(text, text, text, text)
  to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Access-loss cleanup: remove a User's push_subscriptions whenever their role becomes `pending`
-- or their linked Student is deactivated or unlinked.
-- ─────────────────────────────────────────────────────────────
create function public.cleanup_push_subscriptions_on_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'pending'
     or (
       new.role = 'student'
       and (
         new.student_id is null
         or not exists (
           select 1 from public.students s
           where s.id = new.student_id and s.is_active
         )
       )
     ) then
    delete from public.push_subscriptions
    where user_id = new.id;
  end if;
  return null;
end;
$$;

create trigger cleanup_push_subscriptions_on_profile_change
  after update of role, student_id on public.profiles
  for each row
  when (old.role is distinct from new.role or old.student_id is distinct from new.student_id)
  execute function public.cleanup_push_subscriptions_on_profile_change();

revoke execute on function public.cleanup_push_subscriptions_on_profile_change()
  from public, anon, authenticated;

create function public.cleanup_push_subscriptions_on_student_inactive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_subscriptions
  where user_id in (
    select p.id from public.profiles p where p.student_id = new.id
  );
  return null;
end;
$$;

create trigger cleanup_push_subscriptions_on_student_inactive
  after update of is_active on public.students
  for each row
  when (old.is_active and not new.is_active)
  execute function public.cleanup_push_subscriptions_on_student_inactive();

revoke execute on function public.cleanup_push_subscriptions_on_student_inactive()
  from public, anon, authenticated;
