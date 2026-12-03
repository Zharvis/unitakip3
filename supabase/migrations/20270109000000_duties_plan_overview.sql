-- ─────────────────────────────────────────────────────────────
-- Every Student account sees the whole active Duty plan on /me/duties (docs/CONTEXT.md, "Duty").
--
-- duty_plan_overview() returns one row per active (not retired) Duty type, in canonical order
-- (Duty area order, then Duty type order), for the single `active` Duty plan: the Duty type's
-- name, instructions and Duty area, the plan's title and publish time, and the plain-text
-- first/last names of the ACTIVE Students assigned to it, each flagged `is_me` for the caller.
-- A Duty type nobody active is on comes back with an empty `assignees` array.
--
-- Read-only and narrow: the caller is resolved via public.current_student_id(), so staff, pending
-- Users, unlinked or inactive Student accounts get zero rows, and so does everyone while no plan is
-- active. Short codes, student ids, drafts and archived plans are never returned, and RLS on
-- public.students and the Duties tables stays untouched. my_duties() stays for the personal Home
-- tile.
-- ─────────────────────────────────────────────────────────────

create function public.duty_plan_overview()
returns table (
  duty_type_id     bigint,
  duty_name        text,
  duty_description text,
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
    select public.current_student_id() as student_id
  ),
  active_plan as (
    select p.id, p.title, p.published_at
    from public.duty_plans p
    where p.status = 'active'
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name,
    dt.description as duty_description,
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
         and s.is_active
        where da.duty_plan_id = ap.id
          and da.duty_type_id = dt.id
      ),
      '[]'::jsonb
    ) as assignees
  from me
  join active_plan ap on me.student_id is not null
  cross join public.duty_types dt
  join public.duty_areas ar
    on ar.id = dt.area_id
  where dt.retired_at is null
  order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

revoke execute on function public.duty_plan_overview() from public, anon;
grant execute on function public.duty_plan_overview() to authenticated;

comment on function public.duty_plan_overview() is
  'Duties: read-only overview of the active Duty plan for the signed-in active Student account: every active Duty type with the names of the active Students on it, the caller flagged.';
