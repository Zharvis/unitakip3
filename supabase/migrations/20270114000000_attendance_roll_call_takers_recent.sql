-- ─────────────────────────────────────────────────────────────
-- A Roll call taker reads the Roll calls they took for an hour after saving (docs/CONTEXT.md,
-- "Roll call taker"; ADR 0008), so they can look back at it (and, later, copy it). Reading only:
-- what they may change stays the open Roll calls (taker_may_use_roll_call(), can_use_roll_call()).
--
-- 1. taker_may_read_roll_call(): what a taker reads, from a Roll call's own columns: those they
--    may use, plus the saved ones they started or saved, for an hour after saving.
--    can_read_roll_call(id): staff any, a taker those.
-- 2. RLS: "taker read" on roll_calls follows it (and with it roll_call_students' "taker read" and
--    the roll_call_summaries view). The taker's writes to roll_call_students used to follow the
--    Roll calls they could read; they now check can_use_roll_call() themselves.
-- 3. roll_call_roster() answers whoever may read the Roll call.
-- ─────────────────────────────────────────────────────────────

-- 1.
create function public.taker_may_read_roll_call(
  p_status text, p_scope_kind text, p_started_by uuid, p_saved_by uuid, p_saved_at timestamptz
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.taker_may_use_roll_call(p_status, p_scope_kind)
    or (p_status = 'saved' and p_scope_kind <> 'location' and auth.uid() in (p_started_by, p_saved_by)
        and p_saved_at > now() - interval '1 hour');
$$;

comment on function public.taker_may_read_roll_call(text, text, uuid, uuid, timestamptz) is
  'Which Roll calls a Roll call taker reads, from the Roll call''s own columns: those they may use, and those they took, for an hour after saving.';

revoke execute on function public.taker_may_read_roll_call(text, text, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.taker_may_read_roll_call(text, text, uuid, uuid, timestamptz) to authenticated;

create function public.can_read_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roll_calls rc
    where rc.id = p_roll_call_id
      and (public.is_staff()
           or (public.is_roll_call_taker() and public.taker_may_read_roll_call(rc.status, rc.scope_kind, rc.started_by, rc.saved_by, rc.saved_at)))
  );
$$;

revoke execute on function public.can_read_roll_call(bigint) from public, anon;
grant execute on function public.can_read_roll_call(bigint) to authenticated;

-- 2.
drop policy "taker read" on public.roll_calls;
create policy "taker read" on public.roll_calls
  for select to authenticated
  using ((select public.is_roll_call_taker()) and public.taker_may_read_roll_call(status, scope_kind, started_by, saved_by, saved_at));

drop policy "taker insert" on public.roll_call_students;
drop policy "taker update" on public.roll_call_students;
drop policy "taker delete" on public.roll_call_students;
create policy "taker insert" on public.roll_call_students
  for insert to authenticated
  with check ((select public.is_roll_call_taker()) and public.can_use_roll_call(roll_call_id));
create policy "taker update" on public.roll_call_students
  for update to authenticated
  using ((select public.is_roll_call_taker()) and public.can_use_roll_call(roll_call_id))
  with check ((select public.is_roll_call_taker()) and public.can_use_roll_call(roll_call_id));
create policy "taker delete" on public.roll_call_students
  for delete to authenticated
  using ((select public.is_roll_call_taker()) and public.can_use_roll_call(roll_call_id));

-- 3.
create or replace function public.roll_call_roster(p_roll_call_id bigint)
returns table (student_id bigint, first_name text, last_name text, is_active boolean, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, st.is_active, public.student_group_id(st.id)
  from public.roll_call_students s
  join public.students st on st.id = s.student_id
  where s.roll_call_id = p_roll_call_id
    and public.can_read_roll_call(p_roll_call_id);
$$;
