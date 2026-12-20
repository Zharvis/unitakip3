-- Working on (#354, parent spec #352; docs/CONTEXT.md, docs/modules/attendance.md): who has a
-- Roll call open on screen right now.
--
-- 1. roll_call_working_on: one row per (Roll call, User), the last time that User's page polled
--    it. Facility-scoped like the other Attendance tables (same-Facility composite foreign key,
--    immutable facility_id). Clients never touch it directly: no grants to anon or authenticated,
--    RLS on with no policies. It is read and written only through the two functions below.
-- 2. record_roll_call_working_on(id): the caller polled this Roll call just now. Does nothing for a
--    Roll call the caller may not read (can_read_roll_call). Rows older than ten minutes for the
--    same Roll call are cleared on the way (stale ones are ignored by age anyway).
-- 3. roll_calls_working_on(ids): for each of these Roll calls the caller may read, the others (not
--    the caller) whose page polled it within the last 30 seconds, with their full name. An array,
--    so a list of Roll calls reads it in one call. Security definer so the names come from
--    profiles past their RLS (a Roll call taker reads only their own profile); it returns the one
--    name and nothing else of the profile.

-- 1.
create table public.roll_call_working_on (
  facility_id  bigint not null references public.facilities (id) on delete cascade,
  roll_call_id bigint not null,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  primary key (roll_call_id, user_id),
  foreign key (roll_call_id, facility_id) references public.roll_calls (id, facility_id) on delete cascade
);

comment on table public.roll_call_working_on is
  'Working on: when each User''s page last polled a Roll call. Read and written only through record_roll_call_working_on() and roll_calls_working_on().';

create index roll_call_working_on_user_idx on public.roll_call_working_on (user_id);

create trigger roll_call_working_on_prevent_facility_id_update
  before update of facility_id on public.roll_call_working_on
  for each row execute function public.prevent_facility_id_update();

alter table public.roll_call_working_on enable row level security;
revoke all on public.roll_call_working_on from public, anon, authenticated;

-- 2.
create function public.record_roll_call_working_on(p_roll_call_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  if not public.can_read_roll_call(p_roll_call_id) then
    return;
  end if;
  select rc.facility_id into v_facility_id from public.roll_calls rc where rc.id = p_roll_call_id;

  delete from public.roll_call_working_on w
  where w.roll_call_id = p_roll_call_id
    and w.last_seen_at < now() - interval '10 minutes';

  insert into public.roll_call_working_on (facility_id, roll_call_id, user_id, last_seen_at)
  values (v_facility_id, p_roll_call_id, (select auth.uid()), now())
  on conflict (roll_call_id, user_id) do update set last_seen_at = excluded.last_seen_at;
end;
$$;

comment on function public.record_roll_call_working_on(bigint) is
  'Working on: records that the caller''s page polled this Roll call now. Nothing for a Roll call the caller may not read (can_read_roll_call).';

revoke execute on function public.record_roll_call_working_on(bigint) from public, anon;
grant execute on function public.record_roll_call_working_on(bigint) to authenticated;

-- 3.
create function public.roll_calls_working_on(p_roll_call_ids bigint[])
returns table (roll_call_id bigint, user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select w.roll_call_id, w.user_id, p.full_name
  from public.roll_call_working_on w
  join public.profiles p on p.id = w.user_id
  where w.roll_call_id = any (p_roll_call_ids)
    and w.facility_id = (select public.current_facility_id())
    and w.user_id <> (select auth.uid())
    and w.last_seen_at > now() - interval '30 seconds'
    and public.can_read_roll_call(w.roll_call_id);
$$;

comment on function public.roll_calls_working_on(bigint[]) is
  'Working on: for each given Roll call the caller may read (can_read_roll_call), the others whose page polled it within 30 seconds, with their full name.';

revoke execute on function public.roll_calls_working_on(bigint[]) from public, anon;
grant execute on function public.roll_calls_working_on(bigint[]) to authenticated;
