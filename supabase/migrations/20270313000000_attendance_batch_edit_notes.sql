-- A batch edit can now also correct a note (the saved Roll call's Edit mode reviews marks and notes
-- before saving them in one step). An edit with a `note` key carries `expected_note` too: the note
-- it had when loaded (null for none), checked like `expected_mark_id`; `note` is the note to store
-- (null or empty clears it). An edit without a `note` key keeps the note as it is, as before, so the
-- Report's batch edits and the previous release behave the same.
create or replace function public.batch_update_roll_call_marks(p_edits jsonb)
returns table (roll_call_id bigint, student_id bigint)
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
begin
  if not public.is_staff() or v_facility_id is null then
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

revoke execute on function public.batch_update_roll_call_marks(jsonb) from public, anon;
grant execute on function public.batch_update_roll_call_marks(jsonb) to authenticated;
