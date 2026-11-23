-- Reordering Seasons (see docs/CONTEXT.md, "Season"). Admins move a Season one place up or down
-- in the Settings list; Season tabs and selects everywhere follow sort_order, then name.
--
-- The order is the Seasons' current order (sort_order, name, id), with the moved Season swapped
-- with its neighbour, written back as sort_order 1..n. Renumbering gives Seasons that shared a
-- sort order their own places, so a move always changes what the list shows. Only rows whose
-- sort_order changes are updated. Renaming needs no command: the "admin write" policy already
-- lets admins update a Season, and the name's unique and non-empty checks refuse bad names.

create function public.move_season(p_season bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Seasons.' using errcode = 'insufficient_privilege';
  end if;

  -- Lock the Seasons so concurrent moves apply one after the other.
  perform 1 from public.seasons for update;
  select array_agg(id order by sort_order, name, id) into v_ids from public.seasons;

  v_pos := array_position(v_ids, p_season);
  if v_pos is null then
    raise exception 'No Season with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_season;

  update public.seasons s
  set sort_order = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where s.id = o.id and s.sort_order is distinct from o.pos;

  return true;
end;
$$;
revoke execute on function public.move_season(bigint, boolean) from public, anon;
grant execute on function public.move_season(bigint, boolean) to authenticated;
