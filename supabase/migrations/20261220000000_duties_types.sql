-- ─────────────────────────────────────────────────────────────
-- Duties' managed catalog of Duty types (Spec #134, Ticket #135).
--
-- The first table of the Duties Module (ADR 0003, ADR 0004): the ordered list of standing chores
-- admins maintain in Settings and staff read; anon, pending, and Student accounts have no direct
-- access.
--
-- 1. duty_types: unique name (1–120 trimmed chars, case-insensitive trimmed uniqueness), optional
--    plain-text instructions (up to 1,000 trimmed chars, line breaks preserved), manual display
--    order (position, name, id), and nullable retired_at.
-- 2. Admins reorder the list with move_duty_type(), swapping an entry with its neighbour.
-- 3. Admins retire or restore an entry with retire_duty_type(), returning stubbed zero cleanup
--    counts until duty_plans / duty_assignments arrive in #136.
-- 4. Every change is audited (History: Duties, "Duty types").
-- ─────────────────────────────────────────────────────────────

-- 1. Duty types catalog.
create table public.duty_types (
  id          bigint primary key generated always as identity,
  name        text not null check (char_length(btrim(name, E' \t\r\n')) between 1 and 120),
  description text check (description is null or char_length(btrim(description, E' \t\r\n')) between 1 and 1000),
  position    integer not null default 0,
  retired_at  timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

create unique index duty_types_name_ci_idx
  on public.duty_types (lower(btrim(name, E' \t\r\n')));

comment on table public.duty_types is
  'Duties: the facility''s ordered catalog of chores. Retired Duty types are hidden from active planning while kept for archived plans and History.';

-- Access: staff read, admins write; anon, pending, and Student accounts have zero access.
alter table public.duty_types enable row level security;

revoke all on public.duty_types from anon, authenticated;
grant select, insert, update, delete on public.duty_types to authenticated;

create policy "staff read" on public.duty_types
  for select to authenticated using ((select public.is_staff()));
create policy "admin write" on public.duty_types
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 2. Reordering. Canonical order (position, name, id) with the entry swapped with its neighbour,
--    written back as 1..n; only rows whose position changes are updated. Returns false at an end.
create function public.move_duty_type(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Duty types.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_types for update;
  select array_agg(id order by position, name, id) into v_ids from public.duty_types;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Duty type with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.duty_types d
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where d.id = o.id and d.position is distinct from o.pos;

  return true;
end;
$$;

-- 3. Retire / restore. Stubs active_cleared and draft_cleared to 0 until #136 adds duty_plans
--    and duty_assignments.
create function public.retire_duty_type(p_id bigint, p_retired boolean)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can retire or restore Duty types.' using errcode = 'insufficient_privilege';
  end if;

  update public.duty_types
  set retired_at = case when p_retired then coalesce(retired_at, now()) else null end
  where id = p_id;

  if not found then
    raise exception 'No Duty type with this id.' using errcode = 'invalid_parameter_value';
  end if;

  return jsonb_build_object('active_cleared', 0, 'draft_cleared', 0);
end;
$$;

revoke execute on function public.move_duty_type(bigint, boolean) from public, anon;
grant execute on function public.move_duty_type(bigint, boolean) to authenticated;
revoke execute on function public.retire_duty_type(bigint, boolean) from public, anon;
grant execute on function public.retire_duty_type(bigint, boolean) to authenticated;

-- 4. Authorship and History.
create trigger set_authorship
  before insert or update on public.duty_types
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.duty_types
  for each row execute function public.write_audit_log();
