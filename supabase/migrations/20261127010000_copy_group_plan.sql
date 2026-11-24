-- Plan copy (see docs/CONTEXT.md, "Season"): staff start a Group's or a Club's plan for a Season
-- from its plan in another Season instead of typing it again. Clubs share the plan-entry table
-- with Groups (ADR 0001), so one command serves both.

-- Copies every plan entry of `p_group` in `p_from` into `p_to`, with its weekday, times, location
-- and title, in one statement, so all or nothing. Returns how many entries were copied. Runs as
-- the caller: RLS applies, and the authorship and audit triggers make the caller the author of
-- the copies and log them, so they are normal entries afterwards.
--
-- Only an empty target is filled: copying never overwrites or merges a plan.
--
-- Errors: insufficient_privilege (not staff), invalid_parameter_value (`p_from` = `p_to`),
-- object_not_in_prerequisite_state (`p_group` already has entries in `p_to`),
-- foreign_key_violation (an unknown Group or Season). Any error changes nothing.
create function public.copy_group_plan(p_group bigint, p_from bigint, p_to bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_copied integer;
begin
  if not public.is_staff() then
    raise exception 'Only staff can copy a plan.' using errcode = 'insufficient_privilege';
  end if;
  if p_from = p_to then
    raise exception 'The source and target Season are the same.' using errcode = 'invalid_parameter_value';
  end if;

  -- Two copies into the same empty plan at once would both find it empty: take turns per Group.
  perform pg_advisory_xact_lock(hashtext('copy_group_plan'), hashtext(p_group::text));

  if exists (select 1 from public.group_schedule_entries where group_id = p_group and season_id = p_to) then
    raise exception 'The target Season already has a plan.' using errcode = 'object_not_in_prerequisite_state';
  end if;

  insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id, title)
  select group_id, p_to, weekday, start_time, end_time, location_id, title
  from public.group_schedule_entries
  where group_id = p_group and season_id = p_from
  order by weekday, start_time, id;
  get diagnostics v_copied = row_count;

  return v_copied;
end;
$$;

revoke execute on function public.copy_group_plan(bigint, bigint, bigint) from public, anon;
grant execute on function public.copy_group_plan(bigint, bigint, bigint) to authenticated;
