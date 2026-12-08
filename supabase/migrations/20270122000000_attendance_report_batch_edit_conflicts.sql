-- ─────────────────────────────────────────────────────────────
-- Optimistic concurrency conflict detection for Report matrix batch saves (Spec #237, #242).
--
-- Replaces public.batch_update_roll_call_marks(p_edits jsonb) keeping its exact signature.
-- Every edit element must include expected_mark_id (bigint or null). After locking all targeted
-- rows and validating saved Roll calls, existing rows, and active target marks, any row whose
-- current mark_id is distinct from expected_mark_id aborts the entire batch atomically (zero
-- updates, zero History entries) and returns every conflicting (roll_call_id, student_id) pair
-- sorted by (roll_call_id, student_id).
-- ─────────────────────────────────────────────────────────────

create or replace function public.batch_update_roll_call_marks(p_edits jsonb)
returns table (roll_call_id bigint, student_id bigint)
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Only staff can batch edit Roll call marks.' using errcode = 'insufficient_privilege';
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
  order by rcs.roll_call_id, rcs.student_id
  for update of rcs;

  if exists (
    select 1
    from (
      select distinct (e ->> 'roll_call_id')::bigint as roll_call_id
      from jsonb_array_elements(p_edits) e
    ) rc_ids
    left join public.roll_calls rc on rc.id = rc_ids.roll_call_id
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
    left join public.roll_call_marks rcm on rcm.id = m.mark_id
    where m.mark_id is not null
      and (rcm.id is null or rcm.retired_at is not null)
  ) then
    raise exception 'A retired or unknown Roll call mark can''t be given.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    join public.roll_call_students rcs
      on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
     and rcs.student_id = (e ->> 'student_id')::bigint
    where rcs.mark_id is distinct from (
      case
        when (e -> 'expected_mark_id') = 'null'::jsonb then null
        else (e ->> 'expected_mark_id')::bigint
      end
    )
  ) then
    return query
    select rcs.roll_call_id, rcs.student_id
    from jsonb_array_elements(p_edits) e
    join public.roll_call_students rcs
      on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
     and rcs.student_id = (e ->> 'student_id')::bigint
    where rcs.mark_id is distinct from (
      case
        when (e -> 'expected_mark_id') = 'null'::jsonb then null
        else (e ->> 'expected_mark_id')::bigint
      end
    )
    order by rcs.roll_call_id, rcs.student_id;
    return;
  end if;

  update public.roll_call_students rcs
  set mark_id = edits.mark_id
  from (
    select
      (e ->> 'roll_call_id')::bigint as roll_call_id,
      (e ->> 'student_id')::bigint as student_id,
      case
        when (e -> 'mark_id') is null or (e -> 'mark_id') = 'null'::jsonb then null
        else (e ->> 'mark_id')::bigint
      end as mark_id
    from jsonb_array_elements(p_edits) e
  ) edits
  where rcs.roll_call_id = edits.roll_call_id
    and rcs.student_id = edits.student_id
    and rcs.mark_id is distinct from edits.mark_id;

  return;
end;
$$;

comment on function public.batch_update_roll_call_marks(jsonb) is
  'Attendance: staff-only atomic batch update of mark_id across existing rows of saved Roll calls with optimistic concurrency conflict detection.';
