-- Core Notifications: per-User inbox records, audience resolution, settling, RLS, and 90-day
-- retention (ADR 0005). No audit triggers: Notifications stay out of History.

create type public.notification_audience as enum ('user', 'all_staff', 'student', 'group');

create table public.notifications (
  id          bigint primary key generated always as identity,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  module      text not null check (length(btrim(module)) > 0),
  kind        text not null check (length(btrim(kind)) > 0),
  params      jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  link        text not null check (link like '/%'),
  settle_key  text check (settle_key is null or length(btrim(settle_key)) > 0),
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  settled_at  timestamptz
);

-- Unread count per User (unread iff read_at is null and settled_at is null).
create index notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null and settled_at is null;

-- Newest-first inbox paging per User.
create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc, id desc);

-- Settling by (module, settle_key) across all recipients.
create index notifications_settle_idx
  on public.notifications (module, settle_key)
  where settled_at is null and settle_key is not null;

-- 90-day retention purge.
create index notifications_created_at_idx
  on public.notifications (created_at);

-- ─────────────────────────────────────────────────────────────
-- RLS: active Users read only their own Notifications and update only `read_at` on their own
-- unsettled rows. No direct insert or delete; no reopening settled rows as unread.
-- ─────────────────────────────────────────────────────────────
alter table public.notifications enable row level security;

revoke all on public.notifications from anon, authenticated;
grant select, update (read_at) on public.notifications to authenticated;

create policy "own read" on public.notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

create policy "own read_at update" on public.notifications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and settled_at is null
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  )
  with check (
    user_id = (select auth.uid())
    and settled_at is null
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

-- ─────────────────────────────────────────────────────────────
-- Internal privileged functions (service_role and trusted security definer SQL functions/triggers).
-- ─────────────────────────────────────────────────────────────

-- Resolves one of the four fixed audiences at delivery time, skipping Users without active access
-- (pending Users, unlinked student-role Users, inactive Students) and honouring `p_exclude_user_id`.
create function public.resolve_notification_audience(
  p_audience        public.notification_audience,
  p_user_id         uuid default null,
  p_entity_id       bigint default null,
  p_exclude_user_id uuid default null
)
returns table (user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_audience = 'user' then
    if p_user_id is null or p_entity_id is not null then
      raise exception 'Audience "user" requires p_user_id and no p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      left join public.students s on s.id = p.student_id
      where p.id = p_user_id
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'all_staff' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_staff" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      where p.role in ('staff', 'admin')
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'student' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "student" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      join public.students s on s.id = p.student_id
      where p.role = 'student'
        and p.student_id = p_entity_id
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'group' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "group" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select distinct p.id
      from public.group_members gm
      join public.students s on s.id = gm.student_id
      join public.profiles p on p.student_id = s.id
      where gm.group_id = p_entity_id
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;
  end if;
end;
$$;

-- Inserts one Notification per resolved recipient and returns the created rows.
create function public.send_notifications(
  p_module             text,
  p_kind               text,
  p_audience           public.notification_audience,
  p_audience_user_id   uuid default null,
  p_audience_entity_id bigint default null,
  p_exclude_user_id    uuid default null,
  p_params             jsonb default '{}'::jsonb,
  p_link               text default '/',
  p_settle_key         text default null
)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
    insert into public.notifications (user_id, module, kind, params, link, settle_key)
    select r.user_id, p_module, p_kind, coalesce(p_params, '{}'::jsonb), p_link, p_settle_key
    from public.resolve_notification_audience(
      p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id
    ) r
    returning *;
end;
$$;

-- Settles all unsettled Notifications matching (module, settle_key) across all recipients without
-- touching `read_at`. Returns the number of rows settled.
create function public.settle_notifications(
  p_module     text,
  p_settle_key text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications
  set settled_at = now()
  where module = p_module
    and settle_key = p_settle_key
    and settled_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Deletes Notifications (read or unread) older than `p_older_than` (default 90 days).
create function public.purge_old_notifications(
  p_older_than interval default interval '90 days'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.notifications
  where created_at < now() - p_older_than;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid
) from public, anon, authenticated;
grant execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid
) to service_role;

revoke execute on function public.send_notifications(
  text, text, public.notification_audience, uuid, bigint, uuid, jsonb, text, text
) from public, anon, authenticated;
grant execute on function public.send_notifications(
  text, text, public.notification_audience, uuid, bigint, uuid, jsonb, text, text
) to service_role;

revoke execute on function public.settle_notifications(text, text)
  from public, anon, authenticated;
grant execute on function public.settle_notifications(text, text)
  to service_role;

revoke execute on function public.purge_old_notifications(interval)
  from public, anon, authenticated;
grant execute on function public.purge_old_notifications(interval)
  to service_role;

-- ─────────────────────────────────────────────────────────────
-- Daily 90-day retention purge via Supabase pg_cron.
-- ─────────────────────────────────────────────────────────────
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'purge-old-notifications') then
    perform cron.unschedule('purge-old-notifications');
  end if;
  perform cron.schedule(
    'purge-old-notifications',
    '0 3 * * *',
    'select public.purge_old_notifications()'
  );
end;
$$;
