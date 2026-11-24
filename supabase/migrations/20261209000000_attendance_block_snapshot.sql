-- ─────────────────────────────────────────────────────────────
-- A student's Block in a Roll call is a snapshot (docs/CONTEXT.md, "Roll call"): the board's Block
-- when they were added, set on insert. Like the row's Roll call and student, an update keeps it as
-- it was, whatever the client sends; the mark and the note still change.
-- ─────────────────────────────────────────────────────────────

create or replace function public.roll_call_student_marking()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.students where id = new.student_id and is_active) then
      -- An unknown id is left to the foreign key.
      if exists (select 1 from public.students where id = new.student_id) then
        raise exception 'Only active Students can be added to a Roll call.' using errcode = 'invalid_parameter_value';
      end if;
    end if;
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
    new.block_label := old.block_label;
    new.block_source := old.block_source;
    new.block_detail := old.block_detail;
    new.block_location_name := old.block_location_name;
    new.block_location_color := old.block_location_color;
  end if;

  if new.mark_id is not null
     and (tg_op = 'INSERT' or new.mark_id is distinct from old.mark_id)
     and exists (select 1 from public.roll_call_marks where id = new.mark_id and retired_at is not null) then
    raise exception 'A retired Roll call mark can''t be given.' using errcode = 'invalid_parameter_value';
  end if;

  if tg_op = 'INSERT' then
    if new.mark_id is null and new.note is null then
      new.marked_by := null;
      new.marked_at := null;
    else
      new.marked_by := auth.uid();
      new.marked_at := now();
    end if;
  elsif new.mark_id is distinct from old.mark_id or new.note is distinct from old.note then
    new.marked_by := auth.uid();
    new.marked_at := now();
  else
    new.marked_by := old.marked_by;
    new.marked_at := old.marked_at;
  end if;
  return new;
end;
$$;
