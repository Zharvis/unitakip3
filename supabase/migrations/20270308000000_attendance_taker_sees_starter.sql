-- Every Roll call row shows who started it, for Roll call takers too (#322).
--
-- roll_call_summaries is security invoker and joined profiles for the starter's name, so a Roll
-- call taker (a Student account, who reads only their own profile) saw no name on Roll calls staff
-- or other takers started, and several "Untitled roll call" rows they couldn't tell apart.
--
-- 1. roll_call_starter_name(id): the full name of whoever started a Roll call, only for a caller
--    who may read that Roll call (can_read_roll_call(): staff in its Facility, a taker those they
--    list). Security definer so the name comes from profiles past their RLS; it returns the one
--    name and nothing else of the profile.
-- 2. roll_call_summaries reads started_by_name from it instead of the profiles join. Same columns.

-- 1.
create function public.roll_call_starter_name(p_roll_call_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.full_name
  from public.roll_calls rc
  join public.profiles p on p.id = rc.started_by
  where rc.id = p_roll_call_id
    and public.can_read_roll_call(rc.id);
$$;

comment on function public.roll_call_starter_name(bigint) is
  'The full name of who started a Roll call, for a caller who may read it (can_read_roll_call); null otherwise or when the starter is gone.';

-- Called by roll_call_summaries, a security invoker view, so its readers need EXECUTE.
revoke execute on function public.roll_call_starter_name(bigint) from public, anon;
grant execute on function public.roll_call_starter_name(bigint) to authenticated;

-- 2.
create or replace view public.roll_call_summaries with (security_invoker = true) as
select
  rc.id,
  rc.title_id,
  t.name as title,
  rc.status,
  rc.scope_kind,
  rc.scope_label,
  rc.started_at,
  rc.started_by,
  public.roll_call_starter_name(rc.id) as started_by_name,
  rc.saved_at,
  c.total,
  c.unmarked,
  c.counts,
  rc.public_id,
  rc.facility_id
from public.roll_calls rc
left join public.roll_call_titles t on t.id = rc.title_id and t.facility_id = rc.facility_id
cross join lateral (
  select
    count(*) as total,
    count(*) filter (where s.mark_id is null) as unmarked,
    coalesce((
      select jsonb_object_agg(m.mark_id::text, m.n)
      from (
        select mark_id, count(*) as n from public.roll_call_students
        where roll_call_id = rc.id and facility_id = rc.facility_id and mark_id is not null group by mark_id
      ) m
    ), '{}'::jsonb) as counts
  from public.roll_call_students s
  where s.roll_call_id = rc.id
    and s.facility_id = rc.facility_id
) c;

revoke all on public.roll_call_summaries from anon, authenticated;
grant select on public.roll_call_summaries to authenticated;
