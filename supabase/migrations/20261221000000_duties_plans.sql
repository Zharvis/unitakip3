-- ─────────────────────────────────────────────────────────────
-- Standing Duty plans and assignments (Spec #134, Ticket #136).
--
-- A Duty plan assigns one or more active Students to active Duty types and applies every day
-- until a new Duty plan is published. At most one shared `draft` and at most one `active` plan
-- exist at a time; publishing atomically archives the previous `active` plan and promotes the
-- `draft` to `active`.
--
-- 1. duty_plan_status: 'draft' | 'active' | 'archived'.
-- 2. duty_plans: partial unique indexes for singleton draft and singleton active plan, CHECK
--    keeping published_at null iff draft (while allowing published_by to be nulled when a user
--    is deleted), and immutability guards blocking direct mutations to active/archived rows.
-- 3. duty_assignments: duty_plan_id (cascade), duty_type_id (restrict), student_id (cascade),
--    unique per (plan, duty_type, student), direct writes restricted to draft plans for active
--    Students and non-retired Duty types.
-- 4. RLS: Staff (is_staff()) read all plans/assignments and mutate only draft rows; anon,
--    pending, and Student accounts have zero direct table access.
-- 5. Guards: the publish and retire RPCs bypass them through `duties.privileged_op`, trusted only
--    in the table owner's security-definer context.
-- 6. Staff RPC: create_duty_plan_draft(). publish_duty_plan_draft() and the retire_duty_type()
--    upgrade live in 20261223000000_duties_audit.sql (with their History entries).
-- ─────────────────────────────────────────────────────────────

-- 1. Plan status enum.
create type public.duty_plan_status as enum ('draft', 'active', 'archived');

-- 2. Duty plans.
create table public.duty_plans (
  id           bigint primary key generated always as identity,
  status       public.duty_plan_status not null default 'draft',
  title        text check (title is null or char_length(btrim(title, E' \t\r\n')) between 1 and 120),
  published_at timestamptz,
  published_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) on delete set null,
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  constraint duty_plans_publish_state_check check (
    (status = 'draft' and published_at is null and published_by is null)
    or (status in ('active', 'archived') and published_at is not null)
  )
);

create unique index duty_plans_one_draft_idx
  on public.duty_plans ((true))
  where status = 'draft';

create unique index duty_plans_one_active_idx
  on public.duty_plans ((true))
  where status = 'active';

create index duty_plans_status_published_idx
  on public.duty_plans (status, published_at desc, id desc);

comment on table public.duty_plans is
  'Duties: standing daily chore plans (draft -> active -> archived). At most one draft and one active plan exist at a time.';

-- 3. Duty assignments.
create table public.duty_assignments (
  id           bigint primary key generated always as identity,
  duty_plan_id bigint not null references public.duty_plans (id) on delete cascade,
  duty_type_id bigint not null references public.duty_types (id) on delete restrict,
  student_id   bigint not null references public.students (id) on delete cascade,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) on delete set null,
  unique (duty_plan_id, duty_type_id, student_id)
);

create index duty_assignments_plan_type_idx
  on public.duty_assignments (duty_plan_id, duty_type_id);

create index duty_assignments_student_idx
  on public.duty_assignments (student_id);

comment on table public.duty_assignments is
  'Duties: one Student assigned to one Duty type inside a Duty plan. Multiple Duties per Student are allowed.';

-- 4. RLS: Staff read all and write only draft rows; anon, pending, and Student accounts see nothing.
alter table public.duty_plans enable row level security;
alter table public.duty_assignments enable row level security;

revoke all on public.duty_plans, public.duty_assignments from anon, authenticated;
grant select, insert, update, delete on public.duty_plans to authenticated;
grant select, insert, delete on public.duty_assignments to authenticated;

create policy "staff read" on public.duty_plans
  for select to authenticated using ((select public.is_staff()));
create policy "staff insert draft" on public.duty_plans
  for insert to authenticated with check ((select public.is_staff()) and status = 'draft');
create policy "staff update draft" on public.duty_plans
  for update to authenticated
  using ((select public.is_staff()) and status = 'draft')
  with check ((select public.is_staff()) and status = 'draft');
create policy "staff delete draft" on public.duty_plans
  for delete to authenticated using ((select public.is_staff()) and status = 'draft');

create policy "staff read" on public.duty_assignments
  for select to authenticated using ((select public.is_staff()));
create policy "staff insert draft" on public.duty_assignments
  for insert to authenticated
  with check (
    (select public.is_staff())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id and p.status = 'draft'
    )
  );
create policy "staff delete draft" on public.duty_assignments
  for delete to authenticated
  using (
    (select public.is_staff())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id and p.status = 'draft'
    )
  );

-- 5. Guards & authorship triggers.
--    `service_role` is allowed to clean up active/archived plans (e.g. integration test teardown);
--    all application sessions (`authenticated`, `anon`, and direct owner writes outside the
--    publish RPC) must go through the draft -> publish lifecycle.
--
--    Trust boundary: publish_duty_plan_draft() and retire_duty_type() set the transaction-local
--    `duties.privileged_op` flag around their writes. Any session can set a custom setting, so the
--    flag counts only while `current_user` is the table's owner, i.e. inside those
--    security-definer RPCs. A Staff session that sets the flag itself is still guarded; a session
--    already running as the owner (migrations, the SQL editor) is trusted with the tables anyway.
create function public.duties_privileged_op(p_op text, p_relid oid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_setting('duties.privileged_op', true) = p_op
     and current_user = pg_catalog.pg_get_userbyid(
       (select c.relowner from pg_catalog.pg_class c where c.oid = p_relid)
     )
$$;

-- Called from the guard triggers with the writer's rights, so `authenticated` keeps execute (it
-- returns false for any session that isn't the owner).
revoke execute on function public.duties_privileged_op(text, oid) from public, anon;
grant execute on function public.duties_privileged_op(text, oid) to authenticated;

create function public.duty_plans_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'service_role' or public.duties_privileged_op('publish', tg_relid) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Only draft Duty plans can be created directly.'
        using errcode = 'invalid_parameter_value';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status in ('active', 'archived') then
      -- Allow FK `on delete set null` when a staff profile referenced by authorship/publisher is deleted.
      if new.status = old.status
         and new.title is not distinct from old.title
         and new.published_at is not distinct from old.published_at
         and (new.published_by is not distinct from old.published_by
              or (new.published_by is null and not exists (select 1 from public.profiles where id = old.published_by)))
         and (new.created_by is not distinct from old.created_by
              or (new.created_by is null and not exists (select 1 from public.profiles where id = old.created_by)))
         and (new.updated_by is not distinct from old.updated_by
              or (new.updated_by is null and not exists (select 1 from public.profiles where id = old.updated_by)))
      then
        return new;
      end if;
      raise exception 'Active and archived Duty plans are immutable.'
        using errcode = 'invalid_parameter_value';
    end if;

    if new.status <> 'draft' then
      raise exception 'Use publish_duty_plan_draft() to publish a Duty plan.'
        using errcode = 'invalid_parameter_value';
    end if;
    return new;
  end if;

  -- DELETE
  if old.status in ('active', 'archived') then
    raise exception 'Active and archived Duty plans cannot be deleted.'
      using errcode = 'invalid_parameter_value';
  end if;
  return old;
end;
$$;

revoke execute on function public.duty_plans_guard() from public, anon, authenticated;

create trigger duty_plans_guard
  before insert or update or delete on public.duty_plans
  for each row execute function public.duty_plans_guard();

-- Skip set_authorship during internal RI triggers (profile deletion setting created_by/updated_by to null).
create trigger set_authorship
  before insert or update on public.duty_plans
  for each row when (pg_trigger_depth() = 0)
  execute function public.set_authorship();

create function public.duty_assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan_status public.duty_plan_status;
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();

    select status into v_plan_status from public.duty_plans where id = new.duty_plan_id;
    -- Leave unknown plan/student/duty_type ids to foreign-key checks.
    if found and v_plan_status <> 'draft' then
      raise exception 'Assignments can only be added to a draft Duty plan.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (select 1 from public.students where id = new.student_id and not is_active) then
      raise exception 'Only active Students can be assigned to a Duty.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (select 1 from public.duty_types where id = new.duty_type_id and retired_at is not null) then
      raise exception 'Retired Duty types cannot be assigned.'
        using errcode = 'invalid_parameter_value';
    end if;

    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.duty_plan_id = old.duty_plan_id
       and new.duty_type_id = old.duty_type_id
       and new.student_id = old.student_id
       and new.created_at = old.created_at
       and new.created_by is null
       and old.created_by is not null
       and not exists (select 1 from public.profiles where id = old.created_by)
    then
      return new;
    end if;
    raise exception 'Duty assignments cannot be updated; add or remove rows instead.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- DELETE
  if auth.role() = 'service_role' or public.duties_privileged_op('retire', tg_relid) then
    return old;
  end if;

  -- Allow cascade deletes when the parent plan or Student was deleted.
  select status into v_plan_status from public.duty_plans where id = old.duty_plan_id;
  if not found or v_plan_status = 'draft' then
    return old;
  end if;
  if not exists (select 1 from public.students where id = old.student_id) then
    return old;
  end if;

  raise exception 'Assignments can only be removed from a draft Duty plan.'
    using errcode = 'invalid_parameter_value';
end;
$$;

revoke execute on function public.duty_assignments_guard() from public, anon, authenticated;

create trigger duty_assignments_guard
  before insert or update or delete on public.duty_assignments
  for each row execute function public.duty_assignments_guard();

-- 6. Staff RPC: create a new draft Duty plan (empty or copied from an active/archived plan).
--    Omits inactive Students and retired Duty types when copying.
--    Errors: 42501 (not staff), 23505 (draft already exists), 22023 (invalid source plan),
--    23514 (title too long).
create function public.create_duty_plan_draft(
  p_copy_from_plan_id bigint default null,
  p_title text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_draft_id bigint;
  v_title    text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
begin
  if not public.is_staff() then
    raise exception 'Only staff can create a draft Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_copy_from_plan_id is not null and not exists (
    select 1 from public.duty_plans
    where id = p_copy_from_plan_id and status in ('active', 'archived')
  ) then
    raise exception 'Source Duty plan not found.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.duty_plans (status, title)
  values ('draft', v_title)
  returning id into v_draft_id;

  if p_copy_from_plan_id is not null then
    insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
    select v_draft_id, da.duty_type_id, da.student_id
    from public.duty_assignments da
    join public.students s on s.id = da.student_id and s.is_active
    join public.duty_types dt on dt.id = da.duty_type_id and dt.retired_at is null
    where da.duty_plan_id = p_copy_from_plan_id;
  end if;

  return v_draft_id;
end;
$$;

revoke execute on function public.create_duty_plan_draft(bigint, text) from public, anon;
grant execute on function public.create_duty_plan_draft(bigint, text) to authenticated;

-- 7. publish_duty_plan_draft() and the upgraded retire_duty_type() (which clears the retired Duty
--    type from the active plan and open draft) are defined once, with their History entries, in
--    20261223000000_duties_audit.sql.
