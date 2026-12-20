-- A Roll call taker sees and corrects every Roll call dated today (#353; ADR 0008, amended
-- 2026-12-20; docs/modules/attendance.md, "Roll call taker").
--
-- Until now a taker read and worked in every open Roll call, and read the ones they started or
-- saved for an hour after saving, never changing a saved one. Now what they read and may change is
-- one rule: the Roll call is dated today (its start, in the Facility's day, Europe/Berlin as
-- elsewhere) and isn't scoped to a Location, open or saved, whoever took it. Earlier days stay
-- staff-only; deleting stays staff-only (no taker delete policy on roll_calls, unchanged).
--
-- 1. taker_may_use_roll_call(scope_kind, started_at) holds that rule; the old
--    taker_may_use_roll_call(status, scope_kind) and taker_may_read_roll_call(...) go.
-- 2. can_use_roll_call() and can_read_roll_call() (security definer, used by the RPCs and the
--    roll_call_students policies) use it.
-- 3. roll_calls' taker read and update policies use it. The update's WITH CHECK leaves the day out,
--    so a taker may move today's Roll call to an earlier day (and loses it); the lifecycle trigger
--    still refuses a future day.
-- 4. roll_call_lifecycle lets a taker change the date (it was staff only); RLS decides which.
-- 5. batch_update_roll_call_marks (security invoker: reviewed corrections to saved Roll calls, with
--    the conflict check) is open to takers. RLS hides the Roll calls they can't change, so a payload
--    naming one fails as an unknown Roll call, as across Facilities.
-- 6. set_roll_call_date() moves a Roll call's start, so a taker can move one to an earlier day.

-- 1.
create function public.taker_may_use_roll_call(p_scope_kind text, p_started_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_scope_kind <> 'location'
    and (p_started_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date;
$$;

comment on function public.taker_may_use_roll_call(text, timestamptz) is
  'Whether a Roll call taker may read and change a Roll call: dated today (facility-local) and not scoped to a Location (ADR 0008).';

-- Called by RLS policies, so its callers need EXECUTE.
revoke execute on function public.taker_may_use_roll_call(text, timestamptz) from public, anon;
grant execute on function public.taker_may_use_roll_call(text, timestamptz) to authenticated;

-- 2.
create or replace function public.can_use_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roll_calls rc
    where rc.id = p_roll_call_id
      and rc.facility_id = (select public.current_facility_id())
      and (public.is_staff()
           or (public.is_roll_call_taker() and public.taker_may_use_roll_call(rc.scope_kind, rc.started_at)))
  );
$$;

create or replace function public.can_read_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_use_roll_call(p_roll_call_id);
$$;

-- 3.
drop policy "taker read" on public.roll_calls;
create policy "taker read" on public.roll_calls
  for select to authenticated
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.taker_may_use_roll_call(scope_kind, started_at)
  );

drop policy "taker update" on public.roll_calls;
create policy "taker update" on public.roll_calls
  for update to authenticated
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.taker_may_use_roll_call(scope_kind, started_at)
  )
  with check (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and scope_kind <> 'location'
  );

drop function public.taker_may_read_roll_call(text, text, uuid, uuid, timestamptz);
drop function public.taker_may_use_roll_call(text, text);

-- 4.
create or replace function public.roll_call_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.title_id is not null
     and (tg_op = 'INSERT' or new.title_id is distinct from old.title_id)
     and exists (
       select 1 from public.roll_call_titles
       where id = new.title_id and facility_id = new.facility_id and retired_at is not null
     ) then
    raise exception 'A retired Roll call title can''t be assigned.' using errcode = 'invalid_parameter_value';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'open';
    new.started_by := auth.uid();
    new.started_at := now();
    new.saved_by := null;
    new.saved_at := null;
    return new;
  end if;

  new.started_by := old.started_by;

  if new.started_at is distinct from old.started_at then
    if not public.can_take_roll_calls() then
      raise exception 'Only staff and Roll call takers can change a Roll call date.' using errcode = 'insufficient_privilege';
    end if;
    if new.started_at is null then
      raise exception 'Roll call date is required.' using errcode = 'invalid_parameter_value';
    end if;
    if (new.started_at at time zone 'Europe/Berlin')::date > (now() at time zone 'Europe/Berlin')::date then
      raise exception 'A Roll call date can''t be in the future.' using errcode = 'invalid_parameter_value';
    end if;
  end if;

  if old.status = 'saved' and new.status <> 'saved' then
    raise exception 'A saved Roll call can''t be reopened.' using errcode = 'invalid_parameter_value';
  end if;
  if old.status = 'open' and new.status = 'saved' then
    new.saved_by := auth.uid();
    new.saved_at := now();
  else
    new.saved_by := old.saved_by;
    new.saved_at := old.saved_at;
  end if;
  return new;
end;
$$;

-- 5.
create or replace function public.batch_update_roll_call_marks(p_edits jsonb)
returns table (roll_call_id bigint, student_id bigint)
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
begin
  if not public.can_take_roll_calls() or v_facility_id is null then
    raise exception 'Only staff and Roll call takers can batch edit Roll call marks.' using errcode = 'insufficient_privilege';
  end if;

  if p_edits is null
     or jsonb_typeof(p_edits) <> 'array'
     or jsonb_array_length(p_edits) = 0 then
    raise exception 'Batch edits must be a non-empty JSON array.' using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'roll_call_id') <> 'number'
       or not ((e ->> 'roll_call_id') ~ '^[1-9][0-9]{0,17}$')
       or jsonb_typeof(e -> 'student_id') <> 'number'
       or not ((e ->> 'student_id') ~ '^[1-9][0-9]{0,17}$')
       or not (e ? 'expected_mark_id')
       or (
         (e -> 'expected_mark_id') <> 'null'::jsonb
         and (
           jsonb_typeof(e -> 'expected_mark_id') <> 'number'
           or not ((e ->> 'expected_mark_id') ~ '^[1-9][0-9]{0,17}$')
         )
       )
       or (
         (e ? 'mark_id')
         and (e -> 'mark_id') <> 'null'::jsonb
         and (
           jsonb_typeof(e -> 'mark_id') <> 'number'
           or not ((e ->> 'mark_id') ~ '^[1-9][0-9]{0,17}$')
         )
       )
  ) then
    raise exception 'Each batch edit must have positive roll_call_id, student_id, expected_mark_id (or null), and an active mark_id or null.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    where (e ? 'note') <> (e ? 'expected_note')
       or ((e ? 'note') and jsonb_typeof(e -> 'note') not in ('string', 'null'))
       or ((e ? 'expected_note') and jsonb_typeof(e -> 'expected_note') not in ('string', 'null'))
  ) then
    raise exception 'A batch edit''s note and expected_note must come together, each a string or null.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    group by (e ->> 'roll_call_id')::bigint, (e ->> 'student_id')::bigint
    having count(*) > 1
  ) then
    raise exception 'Duplicate (roll_call_id, student_id) pairs in batch edit.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Lock targeted rows in deterministic (roll_call_id, student_id) order to avoid deadlocks.
  perform 1
  from public.roll_call_students rcs
  join (
    select
      (e ->> 'roll_call_id')::bigint as roll_call_id,
      (e ->> 'student_id')::bigint as student_id
    from jsonb_array_elements(p_edits) e
  ) edits
    on edits.roll_call_id = rcs.roll_call_id
   and edits.student_id = rcs.student_id
  where rcs.facility_id = v_facility_id
  order by rcs.roll_call_id, rcs.student_id
  for update of rcs;

  if exists (
    select 1
    from (
      select distinct (e ->> 'roll_call_id')::bigint as roll_call_id
      from jsonb_array_elements(p_edits) e
    ) rc_ids
    left join public.roll_calls rc
      on rc.id = rc_ids.roll_call_id and rc.facility_id = v_facility_id
    where rc.id is null or rc.status <> 'saved'
  ) then
    raise exception 'Batch edits only apply to existing saved Roll calls.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    left join public.roll_call_students rcs
      on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
     and rcs.student_id = (e ->> 'student_id')::bigint
     and rcs.facility_id = v_facility_id
    where rcs.id is null
  ) then
    raise exception 'Batch edits can only update existing Roll call student rows.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    cross join lateral (
      select case
        when (e -> 'mark_id') is null or (e -> 'mark_id') = 'null'::jsonb then null
        else (e ->> 'mark_id')::bigint
      end as mark_id
    ) m
    left join public.roll_call_marks rcm
      on rcm.id = m.mark_id and rcm.facility_id = v_facility_id
    where m.mark_id is not null
      and (rcm.id is null or rcm.retired_at is not null)
  ) then
    raise exception 'A retired or unknown Roll call mark can''t be given.'
      using errcode = 'invalid_parameter_value';
  end if;

  return query
  select rcs.roll_call_id, rcs.student_id
  from jsonb_array_elements(p_edits) e
  join public.roll_call_students rcs
    on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
   and rcs.student_id = (e ->> 'student_id')::bigint
   and rcs.facility_id = v_facility_id
  where rcs.mark_id is distinct from (
    case
      when (e -> 'expected_mark_id') = 'null'::jsonb then null
      else (e ->> 'expected_mark_id')::bigint
    end
  )
     or ((e ? 'note') and rcs.note is distinct from nullif(e ->> 'expected_note', ''))
  order by rcs.roll_call_id, rcs.student_id;

  if found then
    return;
  end if;

  update public.roll_call_students rcs
  set mark_id = edits.mark_id,
      note = case when edits.has_note then edits.note else rcs.note end
  from (
    select
      (e ->> 'roll_call_id')::bigint as roll_call_id,
      (e ->> 'student_id')::bigint as student_id,
      case
        when (e -> 'mark_id') is null or (e -> 'mark_id') = 'null'::jsonb then null
        else (e ->> 'mark_id')::bigint
      end as mark_id,
      e ? 'note' as has_note,
      nullif(e ->> 'note', '') as note
    from jsonb_array_elements(p_edits) e
  ) edits
  where rcs.roll_call_id = edits.roll_call_id
    and rcs.student_id = edits.student_id
    and rcs.facility_id = v_facility_id
    and (
      rcs.mark_id is distinct from edits.mark_id
      or (edits.has_note and rcs.note is distinct from edits.note)
    );

  return;
end;
$$;


-- 6. set_roll_call_date(): moves a Roll call the caller may change to another start. A plain update
--    can't move a taker's Roll call to an earlier day: PostgREST returns the row, and the moved row
--    no longer passes the read policy. Security definer, checked by can_use_roll_call(); the
--    lifecycle trigger still refuses a future day.
create function public.set_roll_call_date(p_roll_call_id bigint, p_started_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.roll_calls rc
  set started_at = p_started_at
  where rc.id = p_roll_call_id
    and rc.facility_id = (select public.current_facility_id())
    and public.can_use_roll_call(rc.id);
  return found;
end;
$$;

comment on function public.set_roll_call_date(bigint, timestamptz) is
  'Moves a Roll call the caller may change (can_use_roll_call) to p_started_at; false when there is none. Never into the future (roll_call_lifecycle).';

revoke execute on function public.set_roll_call_date(bigint, timestamptz) from public, anon;
grant execute on function public.set_roll_call_date(bigint, timestamptz) to authenticated;
