-- Roll call taker (see docs/CONTEXT.md, "Roll call taker", and ADR 0008): a yes/no grant on a
-- Student account, not a role. Admins switch it on and off in the admin console; the "admin update"
-- policy on profiles already keeps everyone else out.
alter table public.profiles
  add column roll_call_taker boolean not null default false;

-- ─────────────────────────────────────────────────────────────
-- keep_student_link() now also keeps the grant: it is granted only to a `student` linked to an
-- active Student.
-- ─────────────────────────────────────────────────────────────
create or replace function public.keep_student_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role <> 'student' then
    new.student_id := null;
  end if;
  if new.student_id is not null
     and new.student_id is distinct from (case tg_op when 'UPDATE' then old.student_id end)
     and not exists (select 1 from public.students where id = new.student_id and is_active) then
    raise exception 'Only an active Student can be linked to an account.'
      using errcode = 'check_violation';
  end if;

  -- The grant lapses wherever the link changes: a role change, unlinking or relinking, and
  -- deleting the Student (its `on delete set null` runs through here too).
  if tg_op = 'UPDATE'
     and (new.role is distinct from old.role or new.student_id is distinct from old.student_id) then
    new.roll_call_taker := false;
  end if;

  -- Granting Roll call taker needs a Student account linked to an active Student.
  if new.roll_call_taker
     and not coalesce(case tg_op when 'UPDATE' then old.roll_call_taker end, false)
     and not (new.role = 'student'
              and exists (select 1 from public.students where id = new.student_id and is_active)) then
    raise exception 'Only a Student account linked to an active Student can take Roll calls.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger keep_student_link on public.profiles;
create trigger keep_student_link
  before insert or update of role, student_id, roll_call_taker on public.profiles
  for each row execute function public.keep_student_link();

-- ─────────────────────────────────────────────────────────────
-- Audit: granting and withdrawing (and a lapse) go into audit_log under `roll_call_taker`, with
-- the linked Student's id as the row id and `student_id` in the snapshots, so History lists them
-- under the Student like every other student entry. No Notification is sent.
-- ─────────────────────────────────────────────────────────────
create function public.write_roll_call_taker_audit()
returns trigger
language plpgsql
security definer   -- nobody has insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor   uuid := auth.uid();
  v_student bigint := coalesce(new.student_id, old.student_id);
begin
  if v_student is null then
    return null;
  end if;
  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'roll_call_taker',
    v_student,
    'update',
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    jsonb_build_object('student_id', v_student, 'roll_call_taker', old.roll_call_taker),
    jsonb_build_object('student_id', v_student, 'roll_call_taker', new.roll_call_taker)
  );
  return null;
end;
$$;

revoke execute on function public.write_roll_call_taker_audit() from public, anon, authenticated;

create trigger write_roll_call_taker_audit
  after update on public.profiles
  for each row
  when (old.roll_call_taker is distinct from new.roll_call_taker)
  execute function public.write_roll_call_taker_audit();

-- ─────────────────────────────────────────────────────────────
-- is_roll_call_taker(): the caller holds the grant and it is in effect, i.e. they are a Student
-- account linked to an active Student (current_student_id()). While the Student is inactive the
-- grant stays stored but has no effect.
-- ─────────────────────────────────────────────────────────────
create function public.is_roll_call_taker()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.students s on s.id = p.student_id
    where p.id = (select auth.uid()) and p.role = 'student' and s.is_active and p.roll_call_taker
  );
$$;

revoke execute on function public.is_roll_call_taker() from public, anon;
grant execute on function public.is_roll_call_taker() to authenticated;
