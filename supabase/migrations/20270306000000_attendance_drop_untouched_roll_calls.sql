-- Starting a Roll call drops the starter's own untouched ones.
--
-- New roll call opens a Roll call at once (docs/modules/attendance.md, "Roll call"), so every press
-- that is then abandoned (the tab closed, the phone locked, Back out of the app) left an open,
-- untitled Roll call behind. They piled up in the Roll calls list, the guide badge and Home's
-- needs-attention chip as identical "Untitled roll call" rows.
--
-- An untouched Roll call holds nothing anyone gave: it is open, has no title, and no student in it
-- has a note or a mark someone set (a Prefilled mark is the schedule's, not a person's). Starting a
-- new one now deletes the caller's own untouched ones first, in the same transaction, so each person
-- has at most one. A copy is never untouched: its marks count as given by whoever copied it.
-- Other people's Roll calls are never touched.

create or replace function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_id          bigint;
  v_rows        jsonb := public.roll_call_new_rows(p_scope_kind, p_students);
begin
  if p_title_id is not null
     and not exists (
       select 1 from public.roll_call_titles
       where id = p_title_id and facility_id = v_facility_id and retired_at is null
     ) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  delete from public.roll_calls rc
  where rc.facility_id = v_facility_id
    and rc.started_by = auth.uid()
    and rc.status = 'open'
    and rc.title_id is null
    and not exists (
      select 1 from public.roll_call_students s
      where s.roll_call_id = rc.id
        and (s.note is not null or (s.mark_id is not null and not s.mark_prefilled))
    );

  insert into public.roll_calls (facility_id, title_id, scope_kind, scope_label)
  values (v_facility_id, p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;

  insert into public.roll_call_students
    (facility_id, roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_facility_id, v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;
