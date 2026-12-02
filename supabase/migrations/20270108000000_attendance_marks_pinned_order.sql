-- ─────────────────────────────────────────────────────────────
-- Present and absent always come first (docs/CONTEXT.md, "Roll call mark"; spec #181, #183).
--
-- Present is always first and absent second in the Roll call marks list; the order admins set
-- only decides the order of the other marks (every mark whose key isn't present or absent).
--
-- 1. The list is renumbered once: present 1, absent 2, the other marks 3..n in their current
--    order, without rewriting authorship or adding History entries.
-- 2. move_roll_call_mark() reads the list with present and absent first, refuses (returns false,
--    no change) to move present or absent, or to move another mark above absent, and writes the
--    order back as 1..n. Added marks already go after the last position, so after both.
-- 3. The database keeps that order whoever writes a position: after any statement that adds marks
--    or changes a position, present must come before absent and absent before every other mark
--    (retired ones included), or the statement fails (check_violation).
-- ─────────────────────────────────────────────────────────────

-- 1. Renumber.
alter table public.roll_call_marks disable trigger set_authorship;
alter table public.roll_call_marks disable trigger write_audit_log;

with ordered as (
  select id, row_number() over (
    order by case key when 'present' then 0 when 'absent' then 1 else 2 end, position, name, id
  ) as pos
  from public.roll_call_marks
)
update public.roll_call_marks m
set position = o.pos
from ordered o
where m.id = o.id and m.position is distinct from o.pos;

alter table public.roll_call_marks enable trigger set_authorship;
alter table public.roll_call_marks enable trigger write_audit_log;

-- 2. Moving.
create or replace function public.move_roll_call_mark(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
  v_pinned int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Roll call marks.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.roll_call_marks for update;
  select array_agg(id order by case key when 'present' then 0 when 'absent' then 1 else 2 end, position, name, id),
         count(*) filter (where key in ('present', 'absent'))
  into v_ids, v_pinned
  from public.roll_call_marks;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  -- Present and absent hold the first places: they don't move, and nothing moves above them.
  if v_pos <= v_pinned or v_other <= v_pinned or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.roll_call_marks m
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where m.id = o.id and m.position is distinct from o.pos;

  return true;
end;
$$;

-- 3. Keeping the order. Checked once per statement, so a renumbering in one statement (as
--    move_roll_call_mark() does) is judged by its result. A mark added without a position (0)
--    would come before present, so the app adds marks after the last position.
create function public.check_roll_call_mark_order()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_present int;
  v_absent int;
begin
  select position into v_present from public.roll_call_marks where key = 'present';
  select position into v_absent from public.roll_call_marks where key = 'absent';
  if v_present >= v_absent
     or exists (select 1 from public.roll_call_marks
                where (key is null or key not in ('present', 'absent')) and position <= v_absent) then
    raise exception 'Present and absent come first and second among the Roll call marks.'
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create trigger roll_call_marks_order
  after insert or update of position on public.roll_call_marks
  for each statement execute function public.check_roll_call_mark_order();
