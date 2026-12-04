-- ─────────────────────────────────────────────────────────────
-- Copying a Roll call (docs/CONTEXT.md, "Roll call"): for Roll calls taken back to back, where
-- little changes. The copy is a new open Roll call, untitled, chosen the same way (scope) for the
-- same students, each with the mark they had in the original; nothing else carries over (no
-- notes, no title). Anyone who may read the original may copy it: staff any, a Roll call taker
-- those they read (ADR 0008).
--
-- copy_roll_call(id, students): p_students are the new rows as start_roll_call() takes them (with
-- the board's Blocks now, from the server); only the original's students are kept, and only its
-- active students (roll_call_new_rows() refuses the rest as for a start). A mark since retired
-- isn't copied: that student starts unmarked (or with a Prefilled mark). The triggers record the
-- caller as who started the copy and gave its marks.
-- ─────────────────────────────────────────────────────────────

create function public.copy_roll_call(p_roll_call_id bigint, p_students jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.roll_calls;
  v_rows   jsonb;
  v_id     bigint;
begin
  if not public.can_read_roll_call(p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_source from public.roll_calls where id = p_roll_call_id;

  v_rows := public.roll_call_new_rows(v_source.scope_kind, (
    select coalesce(jsonb_agg(t.e order by t.ord), '[]')
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where exists (
      select 1 from public.roll_call_students s
      where s.roll_call_id = p_roll_call_id and s.student_id = (t.e ->> 'student_id')::bigint
    )
  ));

  insert into public.roll_calls (title_id, scope_kind, scope_label)
  values (null, v_source.scope_kind, v_source.scope_label)
  returning id into v_id;

  insert into public.roll_call_students
    (roll_call_id, student_id, mark_id,
     block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_id, r.student_id,
    (select s.mark_id
     from public.roll_call_students s
     join public.roll_call_marks m on m.id = s.mark_id and m.retired_at is null
     where s.roll_call_id = p_roll_call_id and s.student_id = r.student_id),
    r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

comment on function public.copy_roll_call(bigint, jsonb) is
  'Opens an untitled copy of a Roll call the caller may read: same scope and students, each with their (active) mark.';

revoke execute on function public.copy_roll_call(bigint, jsonb) from public, anon;
grant execute on function public.copy_roll_call(bigint, jsonb) to authenticated;
