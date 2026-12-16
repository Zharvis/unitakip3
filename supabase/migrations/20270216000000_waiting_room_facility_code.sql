-- ─────────────────────────────────────────────────────────────
-- Waiting room Facility code onboarding & rate limiting (#305, ADR 0017):
--
-- 1. public.facility_join_attempts table (locked down from anon/authenticated) for
--    DB-backed per-user rate limiting of Facility code attempts.
-- 2. public.join_facility_by_code(p_code text): normalizes code, enforces per-user
--    rate limit (5 failed attempts per 15-minute sliding window, SQLSTATE P0429),
--    returns an identical outcome for malformed/nonexistent/inactive codes while
--    recording the attempt, and attaches a pending unassigned User on match.
-- 3. public.leave_facility(): clears profiles.facility_id for a pending User
--    attached to any Facility (active or inactive); refuses approved roles.
-- ─────────────────────────────────────────────────────────────

create table public.facility_join_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index facility_join_attempts_user_time_idx
  on public.facility_join_attempts (user_id, attempted_at desc);

alter table public.facility_join_attempts enable row level security;
revoke all on public.facility_join_attempts from public, anon, authenticated;

create function public.join_facility_by_code(p_code text)
returns table (joined boolean, facility_id bigint, facility_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid             uuid := (select auth.uid());
  v_role            public.app_role;
  v_facility_id     bigint;
  v_recent_attempts int;
  v_normalized      text;
  v_matched_id      bigint;
  v_matched_name    text;
begin
  if v_uid is null then
    raise exception 'Authentication required.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Lock the caller's profile so concurrent join/leave or admin approval calls serialize cleanly.
  select p.role, p.facility_id
  into v_role, v_facility_id
  from public.profiles p
  where p.id = v_uid
  for update;

  if not found or v_role <> 'pending' then
    raise exception 'Only pending users can join a facility.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_facility_id is not null then
    raise exception 'User is already attached to a facility.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- Prune expired attempts for this user and enforce a 5-attempts / 15-minute sliding window.
  delete from public.facility_join_attempts
  where user_id = v_uid
    and attempted_at < now() - interval '15 minutes';

  select count(*)::int
  into v_recent_attempts
  from public.facility_join_attempts
  where user_id = v_uid
    and attempted_at >= now() - interval '15 minutes';

  if v_recent_attempts >= 5 then
    raise exception 'Too many facility code attempts. Please try again later.'
      using errcode = 'P0429';
  end if;

  v_normalized := regexp_replace(upper(btrim(coalesce(p_code, ''))), '[[:space:]-]+', '', 'g');

  select f.id, f.name
  into v_matched_id, v_matched_name
  from public.facilities f
  where f.join_code = v_normalized
    and f.is_active = true;

  if v_matched_id is null then
    insert into public.facility_join_attempts (user_id)
    values (v_uid);

    return query select false, null::bigint, null::text;
    return;
  end if;

  update public.profiles
  set facility_id = v_matched_id
  where id = v_uid;

  return query select true, v_matched_id, v_matched_name;
end;
$$;

revoke execute on function public.join_facility_by_code(text) from public, anon;
grant execute on function public.join_facility_by_code(text) to authenticated;

create function public.leave_facility()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.app_role;
begin
  if v_uid is null then
    raise exception 'Authentication required.'
      using errcode = 'insufficient_privilege';
  end if;

  select p.role
  into v_role
  from public.profiles p
  where p.id = v_uid
  for update;

  if not found or v_role <> 'pending' then
    raise exception 'Only pending users can leave a facility.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.profiles
  set facility_id = null
  where id = v_uid;
end;
$$;

revoke execute on function public.leave_facility() from public, anon;
grant execute on function public.leave_facility() to authenticated;
