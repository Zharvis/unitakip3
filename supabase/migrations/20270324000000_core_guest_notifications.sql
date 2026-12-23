-- Notifications for Guests (#375, ADR 0021):
--
-- A Guest has the Notifications of the Modules they have access to, and no others: a Module's
-- Notification to that one User, linking to a Guest page (/guest/...). The shared audiences and the
-- Core's Notifications never reach them. Access is asked about whenever a Notification is sent,
-- delivered, read or counted, so ending it takes effect at once; giving it back shows the earlier
-- ones again.
--
-- 1. The checks: guest_reads_notification() for the Core's own functions, about any User, and
--    has_any_module_access() for policies, about the signed-in one.
-- 2. Sending: resolve_notification_audience() learns the Module and the link.
-- 3. unread_notification_count(): the number a push puts on the app's icon.
-- 4. Policies: a Guest's Notifications, notification preferences and push subscriptions.
-- 5. A Guest left without a Module gets no push on any device, like anyone else who loses access.
--
-- Every function the previous release calls keeps its parameters, so it keeps working.

-- ── 1. The checks ───────────────────────────────────────────
-- The link rule also keeps back what a User was sent in an earlier role: it may name other people.
create function public.guest_reads_notification(p_user_id uuid, p_module text, p_link text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_link like '/guest/%' and exists (
    select 1
    from public.profiles p
    join public.module_access a on a.user_id = p.id and a.facility_id = p.facility_id
    where p.id = p_user_id
      and p.role = 'guest'
      and a.module_id = p_module
  );
$$;

comment on function public.guest_reads_notification(uuid, text, text) is
  'Whether this User is a Guest who gets this Module''s Notifications with this link. The policies on notifications ask the same about the signed-in User.';

revoke execute on function public.guest_reads_notification(uuid, text, text) from public, anon, authenticated;

create function public.has_any_module_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.facilities f on f.id = p.facility_id
    join public.module_access a on a.user_id = p.id and a.facility_id = p.facility_id
    where p.id = (select auth.uid())
      and p.role = 'guest'
      and f.is_active
  );
$$;

comment on function public.has_any_module_access() is
  'Whether the signed-in User is a Guest who may use any Module, in an active Facility: for what belongs to no Module. A Module''s policies ask has_module_access().';

revoke execute on function public.has_any_module_access() from public, anon;
grant execute on function public.has_any_module_access() to authenticated;

-- ── 2. Sending ──────────────────────────────────────────────
-- Unchanged from 20270309000000_core_user_waiting_notifications.sql except for the last two
-- parameters and the Guest in the 'user' audience. Dropped, not overloaded; only the two functions
-- below call it.
drop function public.resolve_notification_audience(public.notification_audience, uuid, bigint, uuid, bigint);

create function public.resolve_notification_audience(
  p_audience public.notification_audience,
  p_user_id uuid default null,
  p_entity_id bigint default null,
  p_exclude_user_id uuid default null,
  p_facility_id bigint default null,
  p_module text default null,
  p_link text default null
)
returns table (user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  if p_audience = 'user' then
    if p_user_id is null or p_entity_id is not null then
      raise exception 'Audience "user" requires p_user_id and no p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_staff' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_staff" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_students' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_students" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience in ('everyone', 'facility_admins') then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "%" takes neither p_user_id nor p_entity_id.', p_audience
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'student' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "student" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'group' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "group" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  end if;

  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_user_id, p_entity_id, p_exclude_user_id, p_facility_id
  );
  if v_facility_id is null then
    return;
  end if;

  if p_audience = 'user' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.id = p_user_id
        and p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
          or public.guest_reads_notification(p.id, p_module, p_link)
        );

  elsif p_audience = 'all_staff' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role in ('staff', 'facility_admin')
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'all_students' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'everyone' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'facility_admins' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'facility_admin'
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'student' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and p.student_id = p_entity_id
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'group' then
    return query
      select distinct p.id
      from public.group_members gm
      join public.groups g on g.id = gm.group_id and g.facility_id = gm.facility_id
      join public.students s on s.id = gm.student_id and s.facility_id = gm.facility_id
      join public.profiles p on p.student_id = s.id and p.facility_id = gm.facility_id
      join public.facilities f on f.id = gm.facility_id
      where gm.group_id = p_entity_id
        and gm.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;
  end if;
end;
$$;

revoke execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid, bigint, text, text
) from public, anon, authenticated;
grant execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid, bigint, text, text
) to service_role;

-- Both unchanged except for what they hand to resolve_notification_audience().
create or replace function public.send_notifications(
  p_module text,
  p_kind text,
  p_audience public.notification_audience,
  p_audience_user_id uuid default null,
  p_audience_entity_id bigint default null,
  p_exclude_user_id uuid default null,
  p_params jsonb default '{}'::jsonb,
  p_link text default '/',
  p_settle_key text default null,
  p_facility_id bigint default null
)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id, p_facility_id
  );

  return query
    insert into public.notifications (facility_id, user_id, module, kind, params, link, settle_key)
    select v_facility_id, r.user_id, p_module, p_kind, coalesce(p_params, '{}'::jsonb), p_link, p_settle_key
    from public.resolve_notification_audience(
      p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id, v_facility_id,
      p_module, p_link
    ) r
    returning *;
end;
$$;

create or replace function public.claim_due_scheduled_notifications(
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
    select sn.id
    from public.scheduled_notifications sn
    join public.facilities f on f.id = sn.facility_id
    where sn.status = 'pending'
      and sn.send_at <= now()
      and f.is_active
    order by sn.send_at asc, sn.id asc
    limit p_limit
    for update of sn skip locked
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
      insert into public.notifications (facility_id, user_id, module, kind, params, link, settle_key)
      select
        v_schedule.facility_id,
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
        v_schedule.exclude_user_id,
        v_schedule.facility_id,
        v_schedule.module,
        v_schedule.link
      ) r
      returning *;

    update public.scheduled_notifications
    set status = 'delivered',
        delivered_at = now()
    where id = v_schedule.id;
  end loop;
end;
$$;

-- ── 3. Any User's unread count ──────────────────────────────
-- The count the User sees themselves, for the server that sends their pushes.
create function public.unread_notification_count(p_user_id uuid, p_facility_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.notifications n
  join public.profiles p on p.id = n.user_id
  where n.user_id = p_user_id
    and n.facility_id = p_facility_id
    and n.read_at is null
    and n.settled_at is null
    and (p.role <> 'guest' or public.guest_reads_notification(n.user_id, n.module, n.link));
$$;

revoke execute on function public.unread_notification_count(uuid, bigint) from public, anon, authenticated;
grant execute on function public.unread_notification_count(uuid, bigint) to service_role;

-- ── 4. Policies ─────────────────────────────────────────────
alter policy "own read" on public.notifications
  using (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (public.has_module_access(module) and link like '/guest/%')
    )
  );

alter policy "own read_at update" on public.notifications
  using (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and settled_at is null
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (public.has_module_access(module) and link like '/guest/%')
    )
  )
  with check (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and settled_at is null
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (public.has_module_access(module) and link like '/guest/%')
    )
  );

alter policy "own notification_preferences select" on public.notification_preferences
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or public.has_module_access(module)
    )
  );

alter policy "own notification_preferences insert" on public.notification_preferences
  with check (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or public.has_module_access(module)
    )
  );

alter policy "own notification_preferences update" on public.notification_preferences
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or public.has_module_access(module)
    )
  )
  with check (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or public.has_module_access(module)
    )
  );

alter policy "own notification_preferences delete" on public.notification_preferences
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or public.has_module_access(module)
    )
  );

alter policy "own push_subscriptions select" on public.push_subscriptions
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (select public.has_any_module_access())
    )
  );

alter policy "own push_subscriptions insert" on public.push_subscriptions
  with check (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (select public.has_any_module_access())
    )
  );

alter policy "own push_subscriptions update" on public.push_subscriptions
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (select public.has_any_module_access())
    )
  )
  with check (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (select public.has_any_module_access())
    )
  );

alter policy "own push_subscriptions delete" on public.push_subscriptions
  using (
    user_id = (select auth.uid())
    and (
      (select public.is_staff())
      or (select public.current_student_id()) is not null
      or (select public.has_any_module_access())
    )
  );

-- Unchanged except for who may call it.
create or replace function public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_locale text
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
  if v_uid is null or not (
    public.is_staff() or public.current_student_id() is not null or public.has_any_module_access()
  ) then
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

-- ── 5. No Module, no push ───────────────────────────────────
-- Unchanged from 20270323000000_core_restore_guest.sql except for the last statement. Without it a
-- device would stay subscribed after signing out in the waiting room, where nobody can unsubscribe it.
create or replace function public.set_guest_modules(
  p_user_id uuid,
  p_modules text[],
  p_restore boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_role        public.app_role;
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can change Module access.'
      using errcode = 'insufficient_privilege';
  end if;

  select p.role into v_role
    from public.profiles p
   where p.id = p_user_id and p.facility_id = v_facility_id
     for update;
  if not found then
    raise exception 'No User with this id.' using errcode = 'no_data_found';
  end if;

  if p_modules is null
     or (v_role <> 'guest' and cardinality(p_modules) = 0 and p_restore is not true) then
    raise exception 'A new Guest needs at least one Module.'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_role <> 'guest' then
    update public.profiles
    set role = 'guest', student_id = null, roll_call_taker = false
    where id = p_user_id;
  end if;

  delete from public.module_access where user_id = p_user_id and module_id <> all (p_modules);
  insert into public.module_access (user_id, facility_id, module_id)
  select distinct p_user_id, v_facility_id, m from unnest(p_modules) m
  on conflict (user_id, module_id) do nothing;

  if cardinality(p_modules) = 0 then
    delete from public.push_subscriptions where user_id = p_user_id;
  end if;
end;
$$;
