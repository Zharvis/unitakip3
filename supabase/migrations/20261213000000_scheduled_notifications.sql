-- Core Scheduled Notifications & Supabase Cron delivery (ADR 0005).
-- No audit triggers: Scheduled Notifications stay out of History.
-- Inaccessible to `anon` and `authenticated`; only `service_role` (server-only Core) and
-- `pg_cron` interact with scheduled deliveries.

create type public.scheduled_notification_status as enum (
  'pending',
  'delivering',
  'delivered',
  'cancelled'
);

create table public.scheduled_notifications (
  id                 bigint primary key generated always as identity,
  module             text not null check (length(btrim(module)) > 0),
  kind               text not null check (length(btrim(kind)) > 0),
  audience_type      public.notification_audience not null,
  audience_user_id   uuid,
  audience_entity_id bigint,
  exclude_user_id    uuid,
  params             jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  link               text not null check (link like '/%'),
  settle_key         text check (settle_key is null or length(btrim(settle_key)) > 0),
  cancel_key         text check (cancel_key is null or length(btrim(cancel_key)) > 0),
  send_at            timestamptz not null,
  status             public.scheduled_notification_status not null default 'pending',
  created_at         timestamptz not null default now(),
  delivered_at       timestamptz,
  constraint scheduled_notifications_audience_columns_check check (
    (audience_type = 'user' and audience_user_id is not null and audience_entity_id is null)
    or (audience_type = 'all_staff' and audience_user_id is null and audience_entity_id is null)
    or (audience_type in ('student', 'group') and audience_user_id is null and audience_entity_id is not null)
  )
);

-- Claiming due pending schedules.
create index scheduled_notifications_due_idx
  on public.scheduled_notifications (send_at, id)
  where status = 'pending';

-- Cancelling pending schedules by (module, cancel_key).
create index scheduled_notifications_cancel_idx
  on public.scheduled_notifications (module, cancel_key)
  where status = 'pending' and cancel_key is not null;

-- 90-day retention purge for terminal schedules.
create index scheduled_notifications_retention_idx
  on public.scheduled_notifications (coalesce(delivered_at, created_at))
  where status in ('delivered', 'cancelled');

-- ─────────────────────────────────────────────────────────────
-- RLS: completely inaccessible to `anon` and `authenticated`.
-- ─────────────────────────────────────────────────────────────
alter table public.scheduled_notifications enable row level security;

revoke all on public.scheduled_notifications from anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- Internal privileged functions (service_role and trusted SQL callers only).
-- ─────────────────────────────────────────────────────────────

-- Schedules a Notification for future delivery without creating inbox rows early.
create function public.schedule_notification(
  p_module             text,
  p_kind               text,
  p_audience           public.notification_audience,
  p_send_at            timestamptz,
  p_audience_user_id   uuid default null,
  p_audience_entity_id bigint default null,
  p_exclude_user_id    uuid default null,
  p_params             jsonb default '{}'::jsonb,
  p_link               text default '/',
  p_settle_key         text default null,
  p_cancel_key         text default null
)
returns public.scheduled_notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.scheduled_notifications;
begin
  insert into public.scheduled_notifications (
    module,
    kind,
    audience_type,
    audience_user_id,
    audience_entity_id,
    exclude_user_id,
    params,
    link,
    settle_key,
    cancel_key,
    send_at
  )
  values (
    p_module,
    p_kind,
    p_audience,
    p_audience_user_id,
    p_audience_entity_id,
    p_exclude_user_id,
    coalesce(p_params, '{}'::jsonb),
    p_link,
    p_settle_key,
    p_cancel_key,
    p_send_at
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- Marks matching pending schedules as cancelled by `p_id` or by `(p_module, p_cancel_key)`.
-- Safe no-op once already delivering, delivered, or cancelled. Returns the number of rows cancelled.
create function public.cancel_scheduled_notification(
  p_id         bigint default null,
  p_module     text default null,
  p_cancel_key text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_id is not null and p_module is null and p_cancel_key is null then
    update public.scheduled_notifications
    set status = 'cancelled'
    where id = p_id
      and status = 'pending';
  elsif p_id is null and p_module is not null and p_cancel_key is not null then
    update public.scheduled_notifications
    set status = 'cancelled'
    where module = p_module
      and cancel_key = p_cancel_key
      and status = 'pending';
  else
    raise exception 'Provide either p_id alone or both p_module and p_cancel_key.'
      using errcode = 'invalid_parameter_value';
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Atomically claims due pending schedules (`send_at <= now()`) with `for update skip locked`,
-- transitions them to `delivering`, resolves each audience at delivery time, inserts the resulting
-- `notifications` rows, marks the schedules `delivered`, and returns the created recipient rows.
create function public.claim_due_scheduled_notifications(
  p_limit integer default 100
)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed_ids bigint[];
  v_schedule    public.scheduled_notifications%rowtype;
begin
  if p_limit is null or p_limit <= 0 then
    raise exception 'p_limit must be positive.'
      using errcode = 'invalid_parameter_value';
  end if;

  with due as (
    select id
    from public.scheduled_notifications
    where status = 'pending'
      and send_at <= now()
    order by send_at asc, id asc
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.scheduled_notifications s
    set status = 'delivering'
    from due
    where s.id = due.id
    returning s.id
  )
  select coalesce(array_agg(id), '{}'::bigint[])
  into v_claimed_ids
  from claimed;

  if cardinality(v_claimed_ids) = 0 then
    return;
  end if;

  for v_schedule in
    select *
    from public.scheduled_notifications
    where id = any(v_claimed_ids)
    order by send_at asc, id asc
  loop
    return query
      insert into public.notifications (user_id, module, kind, params, link, settle_key)
      select
        r.user_id,
        v_schedule.module,
        v_schedule.kind,
        v_schedule.params,
        v_schedule.link,
        v_schedule.settle_key
      from public.resolve_notification_audience(
        v_schedule.audience_type,
        v_schedule.audience_user_id,
        v_schedule.audience_entity_id,
        v_schedule.exclude_user_id
      ) r
      returning *;

    update public.scheduled_notifications
    set status = 'delivered',
        delivered_at = now()
    where id = v_schedule.id;
  end loop;
end;
$$;

-- Extend daily 90-day retention purge to also remove delivered and cancelled schedules older than
-- `p_older_than` (default 90 days). Pending/delivering schedules are never purged.
create or replace function public.purge_old_notifications(
  p_older_than interval default interval '90 days'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_notif_count integer;
  v_sched_count integer;
begin
  delete from public.notifications
  where created_at < now() - p_older_than;
  get diagnostics v_notif_count = row_count;

  delete from public.scheduled_notifications
  where status in ('delivered', 'cancelled')
    and coalesce(delivered_at, created_at) < now() - p_older_than;
  get diagnostics v_sched_count = row_count;

  return v_notif_count + v_sched_count;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Supabase Cron (pg_cron + pg_net) reading app URL & CRON_SECRET from Vault.
-- Cleanly does nothing when Vault secrets are absent (e.g. local development).
-- ─────────────────────────────────────────────────────────────
create extension if not exists pg_net;

create function public.dispatch_scheduled_notifications()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app_url     text;
  v_cron_secret text;
  v_request_id  bigint;
begin
  select nullif(btrim(decrypted_secret), '')
  into v_app_url
  from vault.decrypted_secrets
  where name = 'notifications_app_url'
  limit 1;

  select nullif(btrim(decrypted_secret), '')
  into v_cron_secret
  from vault.decrypted_secrets
  where name = 'notifications_cron_secret'
  limit 1;

  if v_app_url is null or v_cron_secret is null then
    return null;
  end if;

  select net.http_post(
    url := rtrim(v_app_url, '/') || '/api/cron/notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_cron_secret
    ),
    body := '{}'::jsonb
  )
  into v_request_id;

  return v_request_id;
end;
$$;

revoke execute on function public.schedule_notification(
  text, text, public.notification_audience, timestamptz, uuid, bigint, uuid, jsonb, text, text, text
) from public, anon, authenticated;
grant execute on function public.schedule_notification(
  text, text, public.notification_audience, timestamptz, uuid, bigint, uuid, jsonb, text, text, text
) to service_role;

revoke execute on function public.cancel_scheduled_notification(bigint, text, text)
  from public, anon, authenticated;
grant execute on function public.cancel_scheduled_notification(bigint, text, text)
  to service_role;

revoke execute on function public.claim_due_scheduled_notifications(integer)
  from public, anon, authenticated;
grant execute on function public.claim_due_scheduled_notifications(integer)
  to service_role;

revoke execute on function public.purge_old_notifications(interval)
  from public, anon, authenticated;
grant execute on function public.purge_old_notifications(interval)
  to service_role;

revoke execute on function public.dispatch_scheduled_notifications()
  from public, anon, authenticated;
grant execute on function public.dispatch_scheduled_notifications()
  to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'dispatch-scheduled-notifications') then
    perform cron.unschedule('dispatch-scheduled-notifications');
  end if;
  perform cron.schedule(
    'dispatch-scheduled-notifications',
    '*/5 * * * *',
    'select public.dispatch_scheduled_notifications()'
  );
end;
$$;
