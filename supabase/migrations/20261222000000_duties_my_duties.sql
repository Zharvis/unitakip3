-- ─────────────────────────────────────────────────────────────
-- Narrow Student read RPC for My duties (Spec #134, Ticket #138).
--
-- Returns ONLY the caller's own Duties on the single `active` Duty plan, ordered by Duty type
-- display order (position, name, id), along with the plain-text first/last names of active
-- co-assigned partners on each same Duty (excluding the caller and any inactive Student).
--
-- Strictly resolves the caller via public.current_student_id(), so non-Students, pending Users,
-- unlinked Student accounts, and inactive Students receive zero rows. Keeps RLS on
-- public.students, duty_plans, duty_assignments, and duty_types completely untouched.
-- ─────────────────────────────────────────────────────────────

create function public.my_duties()
returns table (
  duty_type_id     bigint,
  duty_name        text,
  duty_description text,
  duty_position    integer,
  plan_id          bigint,
  plan_title       text,
  published_at     timestamptz,
  partners         jsonb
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
    dt.position as duty_position,
    ap.id as plan_id,
    ap.title as plan_title,
    ap.published_at as published_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'first_name', ps.first_name,
            'last_name', ps.last_name
          )
          order by lower(ps.first_name), lower(ps.last_name), ps.id
        )
        from public.duty_assignments pda
        join public.students ps
          on ps.id = pda.student_id
         and ps.is_active
        where pda.duty_plan_id = ap.id
          and pda.duty_type_id = dt.id
          and pda.student_id <> me.student_id
      ),
      '[]'::jsonb
    ) as partners
  from me
  join active_plan ap on me.student_id is not null
  join public.duty_assignments da
    on da.duty_plan_id = ap.id
   and da.student_id = me.student_id
  join public.duty_types dt
    on dt.id = da.duty_type_id
   and dt.retired_at is null
  order by dt.position, dt.name, dt.id;
$$;

revoke execute on function public.my_duties() from public, anon;
grant execute on function public.my_duties() to authenticated;

comment on function public.my_duties() is
  'Duties: read-only active Duty assignments for the signed-in active Student account, including active co-assigned partner names only.';
