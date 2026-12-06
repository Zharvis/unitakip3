-- ─────────────────────────────────────────────────────────────
-- One Roll call mark edit, all or nothing; and which list entries are in use, in one read
-- (docs/CONTEXT.md, "Roll call mark", "Mark weight", "Mark link"; ADR 0009, ADR 0010; issue #218).
--
-- 1. update_roll_call_mark(): a mark's name, colour and code, and optionally its Mark weight and
--    its Mark links, in one transaction. A refused weight or a Location linked to another mark
--    rolls back the whole edit, History entries included. It runs with the caller's rights: the
--    table's policies (admins write) and triggers (seeded marks, fixed weights, authorship,
--    write_audit_log) apply as for a direct write, and set_roll_call_mark_locations() checks the
--    links as before.
-- 2. roll_call_lists_used(): the Roll call titles a Roll call is under and the marks a student has
--    in one, in a single query instead of one probe per entry. Under the caller's RLS.
-- ─────────────────────────────────────────────────────────────

-- 1.
create function public.update_roll_call_mark(
  p_id bigint,
  p_name text,
  p_color text,
  p_code text,
  p_set_weight boolean default false,
  p_weight smallint default null,
  p_set_locations boolean default false,
  p_location_ids bigint[] default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Two statements, not a `case` on the weight: no client may read the weight column (20270113000000).
  if p_set_weight then
    update public.roll_call_marks set name = p_name, color = p_color, code = p_code, weight = p_weight where id = p_id;
  else
    update public.roll_call_marks set name = p_name, color = p_color, code = p_code where id = p_id;
  end if;
  -- No row: no such mark, or one the caller can't change (RLS: admins only).
  if not found then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;

  if p_set_locations then
    perform public.set_roll_call_mark_locations(p_id, p_location_ids);
  end if;
end;
$$;

revoke execute on function public.update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[]) from public, anon;
grant execute on function public.update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[]) to authenticated;

-- 2. The indexes roll_calls_title_idx and roll_call_students_mark_idx answer each `exists`.
create function public.roll_call_lists_used()
returns table (list text, id bigint)
language sql
stable
set search_path = ''
as $$
  select 'title', t.id from public.roll_call_titles t
  where exists (select 1 from public.roll_calls r where r.title_id = t.id)
  union all
  select 'mark', m.id from public.roll_call_marks m
  where exists (select 1 from public.roll_call_students s where s.mark_id = m.id);
$$;

revoke execute on function public.roll_call_lists_used() from public, anon;
grant execute on function public.roll_call_lists_used() to authenticated;
