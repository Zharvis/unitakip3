-- The Used today warning (#357; docs/modules/attendance.md, "Roll call title").
--
-- Picking a title another Roll call dated today is under lists those Roll calls: who started each,
-- when, open or saved, and a link to open it. roll_call_titles_used_today() gave only the title
-- ids; roll_calls_used_today() gives the Roll calls.
--
-- roll_calls_used_today(p_except): every Roll call dated today (its start, in the Facility's day,
-- Europe/Berlin as elsewhere), open or saved, marked or not, under a title, except p_except (the
-- one whose title is being switched), for anyone who takes Roll calls. Security definer because a
-- Roll call taker can't read the ones scoped to a Location, nor the starter's profile: for a Roll
-- call the caller can't read (can_read_roll_call) it returns only the title, the starter's name and
-- the start, with can_open false and public_id and status null.
--
-- roll_call_titles_used_today() is no longer called by the app; it goes one release later
-- (docs/module-conventions.md, "Migrations").

create function public.roll_calls_used_today(p_except bigint default null)
returns table (
  title_id        bigint,
  public_id       text,
  status          text,
  started_by_name text,
  started_at      timestamptz,
  can_open        boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select rc.title_id,
    case when r.can_open then rc.public_id end,
    case when r.can_open then rc.status end,
    p.full_name,
    rc.started_at,
    r.can_open
  from public.roll_calls rc
  cross join lateral (select public.can_read_roll_call(rc.id) as can_open) r
  left join public.profiles p on p.id = rc.started_by
  where public.can_take_roll_calls()
    and rc.facility_id = public.current_facility_id()
    and rc.title_id is not null
    and rc.id is distinct from p_except
    and (rc.started_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date
  order by rc.started_at, rc.id;
$$;

comment on function public.roll_calls_used_today(bigint) is
  'Used today: the Roll calls dated today under a title, but p_except, for anyone who takes Roll calls. One the caller can''t read gives only its title, starter''s name and start.';

revoke execute on function public.roll_calls_used_today(bigint) from public, anon;
grant execute on function public.roll_calls_used_today(bigint) to authenticated;
