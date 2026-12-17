-- Fix unqualified facility_id tautology in "own announcement_dismissals insert" RLS policy.

drop policy if exists "own announcement_dismissals insert" on public.announcement_dismissals;

create policy "own announcement_dismissals insert" on public.announcement_dismissals
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and (select public.current_student_id()) is not null
    and exists (
      select 1 from public.announcements a
      where a.id = announcement_dismissals.announcement_id
        and a.facility_id = announcement_dismissals.facility_id
    )
  );
