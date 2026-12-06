-- ─────────────────────────────────────────────────────────────
-- Slim public.my_duties() to only what the Student Home tile reads (Issue #220).
--
-- Now that /me/duties reads the whole active Duty plan through public.duty_plan_overview(),
-- public.my_duties() serves only the Student Home tile summary. Drop the unused `partners` JSONB
-- subquery and unused plan/description/position columns while preserving canonical Duty area
-- ordering and ADR 0006's narrow security-definer access via public.current_student_id().
-- ─────────────────────────────────────────────────────────────

drop function public.my_duties();

create function public.my_duties()
returns table (
  duty_type_id bigint,
  duty_name    text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.current_student_id() as student_id
  ),
  active_plan as (
    select p.id
    from public.duty_plans p
    where p.status = 'active'
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name
  from me
  join active_plan ap on me.student_id is not null
  join public.duty_assignments da
    on da.duty_plan_id = ap.id
   and da.student_id = me.student_id
  join public.duty_types dt
    on dt.id = da.duty_type_id
   and dt.retired_at is null
  join public.duty_areas ar
    on ar.id = dt.area_id
  order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

revoke execute on function public.my_duties() from public, anon;
grant execute on function public.my_duties() to authenticated;

comment on function public.my_duties() is
  'Duties: read-only active Duty ids and names for the signed-in active Student account, in canonical Duty area and Duty type order (used by the Student Home tile).';
