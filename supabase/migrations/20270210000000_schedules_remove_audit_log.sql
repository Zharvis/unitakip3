-- ─────────────────────────────────────────────────────────────
-- Schedules: replace audit_log dependencies (withdrawn_at on uni_plan_submissions,
-- student_uni_plan_changes for uni_plan_last_changed) and remove Schedules audit triggers/writes.
-- ─────────────────────────────────────────────────────────────

-- 1. Submission withdrawal timestamp.
alter table public.uni_plan_submissions
  add column withdrawn_at timestamptz;

update public.uni_plan_submissions s
set withdrawn_at = coalesce(
  (
    select max(a.changed_at)
    from public.audit_log a
    where a.table_name = 'uni_plan_submissions'
      and a.action = 'update'
      and a.row_id = s.id
      and a.new_data ->> 'status' = 'withdrawn'
  ),
  s.submitted_at
)
where s.status = 'withdrawn';

alter table public.uni_plan_submissions
  add constraint uni_plan_submissions_withdrawn_at_check
  check ((status = 'withdrawn') = (withdrawn_at is not null));

create or replace function public.withdraw_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.uni_plan_submissions
  set status = 'withdrawn', withdrawn_at = now()
  where id = p_id and status = 'pending' and student_id = public.current_student_id();
  if not found then
    raise exception 'No pending submission of yours with this id.' using errcode = 'no_data_found';
  end if;
end;
$$;

create or replace function public.withdraw_pending_uni_plan_submission(p_student bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.uni_plan_submissions
  set status = 'withdrawn', withdrawn_at = now()
  where student_id = p_student and status = 'pending';
$$;

-- 2. Uni plan last-changed tracking table (replaces audit_log scan in uni_plan_last_changed()).
create table public.student_uni_plan_changes (
  student_id bigint primary key references public.students (id) on delete cascade,
  changed_at timestamptz not null
);

alter table public.student_uni_plan_changes enable row level security;
revoke all on public.student_uni_plan_changes from anon, authenticated;

insert into public.student_uni_plan_changes (student_id, changed_at)
select (coalesce(a.new_data, a.old_data) ->> 'student_id')::bigint, max(a.changed_at)
from public.audit_log a
join public.students s on s.id = (coalesce(a.new_data, a.old_data) ->> 'student_id')::bigint
where a.table_name = 'student_schedule_entries'
   or (a.table_name = 'uni_plan_submissions'
       and a.old_data ->> 'status' = 'pending'
       and a.new_data ->> 'status' = 'confirmed')
group by 1;

create function public.record_uni_plan_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student bigint;
  v_old     jsonb;
  v_new     jsonb;
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    if (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
      return null;
    end if;
  end if;

  v_student := case when tg_op = 'DELETE' then old.student_id else new.student_id end;

  if tg_op = 'DELETE' and not exists (select 1 from public.students where id = v_student) then
    return null;
  end if;

  insert into public.student_uni_plan_changes (student_id, changed_at)
  values (v_student, now())
  on conflict (student_id) do update set changed_at = excluded.changed_at;

  return null;
end;
$$;
revoke execute on function public.record_uni_plan_change() from public, anon, authenticated;

create trigger record_uni_plan_change
  after insert or update or delete on public.student_schedule_entries
  for each row execute function public.record_uni_plan_change();

create or replace function public.confirm_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student bigint;
begin
  if not public.is_staff() then
    raise exception 'Only staff can confirm a Uni plan submission.' using errcode = 'insufficient_privilege';
  end if;

  select student_id into v_student from public.uni_plan_submissions where id = p_id;
  perform 1 from public.students where id = v_student for update;

  perform 1 from public.uni_plan_submissions where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;

  delete from public.student_schedule_entries where student_id = v_student;
  insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title)
  select v_student, e.weekday, e.start_time, e.end_time, e.title
  from public.uni_plan_submission_entries e
  where e.submission_id = p_id;

  update public.uni_plan_submissions
  set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id;

  insert into public.student_uni_plan_changes (student_id, changed_at)
  values (v_student, now())
  on conflict (student_id) do update set changed_at = excluded.changed_at;
end;
$$;

create or replace function public.uni_plan_last_changed(p_student bigint default null)
returns table (student_id bigint, changed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_own bigint;
begin
  if not public.is_staff() then
    v_own := public.current_student_id();
    if v_own is null or (p_student is not null and p_student <> v_own) then
      raise exception 'Only staff can read when another Student''s Uni plan changed.'
        using errcode = 'insufficient_privilege';
    end if;
    p_student := v_own;
  end if;

  return query
  select s.id, c.changed_at
  from public.students s
  left join public.student_uni_plan_changes c on c.student_id = s.id
  where p_student is null or s.id = p_student;
end;
$$;

drop index if exists public.audit_log_uni_plan_student_idx;

-- 3. Drop Schedules audit triggers and remove audit_log writes from archive RPCs.
drop trigger if exists write_audit_log on public.student_exceptions;
drop trigger if exists write_audit_log on public.student_schedule_entries;
drop trigger if exists write_audit_log on public.group_schedule_entries;
drop trigger if exists write_audit_log on public.uni_plan_submissions;
drop trigger if exists write_audit_log on public.uni_plan_submission_entries;
drop trigger if exists write_audit_log on public.holiday_periods;
drop trigger if exists write_audit_log on public.schedules_settings;
drop trigger if exists write_group_plan_archive_audit on public.group_plan_archives;
drop trigger if exists remember_deleting_group_plan_archive on public.group_plan_archives;

create or replace function public.archive_group_plan(p_group bigint, p_name text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_archived_at timestamptz := now();
  v_name        text;
  v_archive_id  bigint;
begin
  if not public.is_staff() then
    raise exception 'Only staff can archive a plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_group is null then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_name := nullif(btrim(p_name, E' \t\r\n'), '');
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(p_group::text));

  if not exists (select 1 from public.groups g where g.id = p_group) then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if not exists (select 1 from public.group_schedule_entries where group_id = p_group) then
    raise exception 'Active plan has no entries to archive.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  insert into public.group_plan_archives (group_id, name, archived_at)
  values (p_group, v_name, v_archived_at)
  returning id into v_archive_id;

  insert into public.group_plan_archive_entries
    (archive_id, weekday, start_time, end_time, location_id, title)
  select v_archive_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_schedule_entries e
  where e.group_id = p_group
  order by e.weekday, e.start_time, e.id;

  delete from public.group_schedule_entries where group_id = p_group;

  return v_archive_id;
end;
$$;

create or replace function public.activate_group_plan_archive(
  p_archive        bigint,
  p_outgoing_name  text default null,
  p_replace_active boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outgoing_name       text;
  v_group_id            bigint;
  v_outgoing_archive_id bigint := null;
  v_activated_count     integer;
begin
  if not public.is_staff() then
    raise exception 'Only staff can activate an archived plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_archive is null then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_outgoing_name := nullif(btrim(p_outgoing_name, E' \t\r\n'), '');
  if v_outgoing_name is not null and char_length(v_outgoing_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  select a.group_id into v_group_id
  from public.group_plan_archives a
  where a.id = p_archive;

  if not found then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(v_group_id::text));

  -- Re-verify the target Archived plan after acquiring the per-Group lock.
  if not exists (select 1 from public.group_plan_archives a where a.id = p_archive) then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (select 1 from public.group_schedule_entries where group_id = v_group_id) then
    -- Checked under the lock: a caller that saw an empty active plan has not confirmed replacing
    -- (and naming) the entries that appeared since.
    if not coalesce(p_replace_active, false) then
      raise exception 'Active plan has entries; confirm replacing it.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;
    v_outgoing_archive_id := public.archive_group_plan(v_group_id, v_outgoing_name);
  end if;

  insert into public.group_schedule_entries
    (group_id, weekday, start_time, end_time, location_id, title)
  select v_group_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_plan_archive_entries e
  where e.archive_id = p_archive
  order by e.weekday, e.start_time, e.id;
  get diagnostics v_activated_count = row_count;

  return jsonb_build_object(
    'activated_entries', v_activated_count,
    'outgoing_archive_id', v_outgoing_archive_id
  );
end;
$$;

drop function if exists public.write_group_plan_entry_audit();
drop function if exists public.write_group_plan_archive_audit();
drop function if exists public.remember_deleting_group_plan_archive();
