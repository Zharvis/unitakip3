-- ─────────────────────────────────────────────────────────────
-- Reps on a Student account's reads (#367, ADR 0020).
--
-- public.my_duties() and public.duty_plan_overview() inner-joined the Duty area, so a Rep (no Duty
-- area) never reached a Student account. Both now left-join the area, return the Duty type's
-- `kind` ('duty' or 'rep'), and order Reps after every Duty area (nulls last), in Rep order.
-- duty_plan_overview() returns a null area_id and area_name for a Rep. Nothing else is exposed:
-- the same security-definer access via public.current_student_id() (ADR 0006), the same columns
-- plus `kind`. The return types change, so both functions are dropped and recreated with their
-- grants. No data is read or rewritten.
-- ─────────────────────────────────────────────────────────────

drop function public.my_duties();

create function public.my_duties()
returns table (
  duty_type_id bigint,
  duty_name    text,
  kind         text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.current_student_id() as student_id,
      public.current_facility_id() as facility_id
  ),
  active_plan as (
    select p.id, p.facility_id
    from public.duty_plans p
    join me on p.facility_id = me.facility_id
    where p.status = 'active'
      and me.student_id is not null
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name,
    dt.kind as kind
  from me
  join active_plan ap on true
  join public.duty_assignments da
    on da.duty_plan_id = ap.id
   and da.facility_id = ap.facility_id
   and da.student_id = me.student_id
  join public.duty_types dt
    on dt.id = da.duty_type_id
   and dt.facility_id = ap.facility_id
   and dt.retired_at is null
  left join public.duty_areas ar
    on ar.id = dt.area_id
   and ar.facility_id = ap.facility_id
  order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

revoke execute on function public.my_duties() from public, anon;
grant execute on function public.my_duties() to authenticated;

comment on function public.my_duties() is
  'Duties: read-only active Duty ids, names and kinds for the signed-in active Student account, in canonical Duty order with Reps last (used by the Student Home tile).';

drop function public.duty_plan_overview();

create function public.duty_plan_overview()
returns table (
  duty_type_id     bigint,
  duty_name        text,
  duty_description text,
  kind             text,
  area_id          bigint,
  area_name        text,
  plan_id          bigint,
  plan_title       text,
  published_at     timestamptz,
  assignees        jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.current_student_id() as student_id,
      public.current_facility_id() as facility_id
  ),
  active_plan as (
    select p.id, p.facility_id, p.title, p.published_at
    from public.duty_plans p
    join me on p.facility_id = me.facility_id
    where p.status = 'active'
      and me.student_id is not null
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name,
    dt.description as duty_description,
    dt.kind as kind,
    ar.id as area_id,
    ar.name as area_name,
    ap.id as plan_id,
    ap.title as plan_title,
    ap.published_at as published_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'first_name', s.first_name,
            'last_name', s.last_name,
            'is_me', s.id = me.student_id
          )
          order by lower(s.last_name), lower(s.first_name), s.id
        )
        from public.duty_assignments da
        join public.students s
          on s.id = da.student_id
         and s.facility_id = ap.facility_id
         and s.is_active
        where da.duty_plan_id = ap.id
          and da.facility_id = ap.facility_id
          and da.duty_type_id = dt.id
      ),
      '[]'::jsonb
    ) as assignees
  from me
  join active_plan ap on true
  join public.duty_types dt
    on dt.facility_id = ap.facility_id
   and dt.retired_at is null
  left join public.duty_areas ar
    on ar.id = dt.area_id
   and ar.facility_id = ap.facility_id
  order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

revoke execute on function public.duty_plan_overview() from public, anon;
grant execute on function public.duty_plan_overview() to authenticated;

comment on function public.duty_plan_overview() is
  'Duties: read-only overview of the active Duty plan for the signed-in active Student account: every active Duty type (Reps last, with no Duty area) and its kind, with the names of the active Students on it, the caller flagged.';
