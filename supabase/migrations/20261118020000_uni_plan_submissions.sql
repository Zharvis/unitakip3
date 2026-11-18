-- Uni plan submissions (see docs/CONTEXT.md, "Uni plan submission" and "Permissions").
--
-- A Student account proposes a replacement for its whole Uni plan. A submission holds the
-- proposed entries; the Uni plan itself (student_schedule_entries) is left untouched until staff
-- confirm it. A Student has at most one pending submission: submitting again withdraws the old
-- one. Decided submissions are kept as a record of requests.
--
-- Nobody writes to these tables directly. Students go through submit_uni_plan() and
-- withdraw_uni_plan_submission(); staff confirm and reject through their own functions.

create type public.uni_plan_submission_status as enum ('pending', 'confirmed', 'rejected', 'withdrawn');

create table public.uni_plan_submissions (
  id            bigint primary key generated always as identity,
  student_id    bigint not null references public.students (id) on delete cascade,
  status        public.uni_plan_submission_status not null default 'pending',
  submitted_by  uuid references public.profiles (id) on delete set null,
  submitted_at  timestamptz not null default now(),
  -- Set when staff confirm or reject. A withdrawal is recorded in the audit log.
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  reason        text,                     -- optional, only for `rejected`
  check ((status in ('confirmed', 'rejected')) = (reviewed_at is not null)),
  check (reason is null or status = 'rejected')
);

-- At most one pending submission per Student.
create unique index uni_plan_submissions_one_pending
  on public.uni_plan_submissions (student_id) where status = 'pending';
create index uni_plan_submissions_student_idx
  on public.uni_plan_submissions (student_id, submitted_at desc);

-- The proposed entries: the same rules as Uni plan entries (student_schedule_entries).
create table public.uni_plan_submission_entries (
  id             bigint primary key generated always as identity,
  submission_id  bigint not null references public.uni_plan_submissions (id) on delete cascade,
  weekday        smallint not null check (weekday between 1 and 7),
  start_time     time not null,
  end_time       time not null,
  title          text,
  check (start_time < end_time)
);
create index uni_plan_submission_entries_submission_idx
  on public.uni_plan_submission_entries (submission_id);

-- ─────────────────────────────────────────────────────────────
-- Reads: students their own submissions, staff all of them. No direct writes.
-- ─────────────────────────────────────────────────────────────
alter table public.uni_plan_submissions        enable row level security;
alter table public.uni_plan_submission_entries enable row level security;

revoke all on public.uni_plan_submissions, public.uni_plan_submission_entries from anon, authenticated;
grant select on public.uni_plan_submissions, public.uni_plan_submission_entries to authenticated;

create policy "staff read" on public.uni_plan_submissions
  for select to authenticated using ((select public.is_staff()));
create policy "student own read" on public.uni_plan_submissions
  for select to authenticated using (student_id = (select public.current_student_id()));

create policy "staff read" on public.uni_plan_submission_entries
  for select to authenticated using ((select public.is_staff()));
create policy "student own read" on public.uni_plan_submission_entries
  for select to authenticated using (
    exists (
      select 1 from public.uni_plan_submissions s
      where s.id = uni_plan_submission_entries.submission_id
        and s.student_id = (select public.current_student_id())
    )
  );

-- Every change is audited.
create trigger write_audit_log
  after insert or update or delete on public.uni_plan_submissions
  for each row execute function public.write_audit_log();
create trigger write_audit_log
  after insert or update or delete on public.uni_plan_submission_entries
  for each row execute function public.write_audit_log();

-- ─────────────────────────────────────────────────────────────
-- submit_uni_plan(entries): the caller's Student account submits a new Uni plan. `p_entries` is a
-- JSON array of {weekday, start_time, end_time, title?}; an empty array proposes an empty plan.
-- A pending submission of the same Student is withdrawn first. Returns the new submission's id.
-- ─────────────────────────────────────────────────────────────
create function public.submit_uni_plan(p_entries jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student bigint := public.current_student_id();
  v_id      bigint;
begin
  if v_student is null then
    raise exception 'Only a Student account can submit a Uni plan.'
      using errcode = 'insufficient_privilege';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'The entries must be a JSON array.' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(p_entries) > 100 then
    raise exception 'A Uni plan can have at most 100 entries.' using errcode = 'check_violation';
  end if;

  -- Serialise submissions of one Student, so two at once can't both find nothing pending.
  perform 1 from public.students where id = v_student for update;

  update public.uni_plan_submissions set status = 'withdrawn'
  where student_id = v_student and status = 'pending';

  insert into public.uni_plan_submissions (student_id, submitted_by)
  values (v_student, auth.uid())
  returning id into v_id;

  -- Bad weekdays and times fail the table's checks or the casts.
  insert into public.uni_plan_submission_entries (submission_id, weekday, start_time, end_time, title)
  select v_id, (e ->> 'weekday')::smallint, (e ->> 'start_time')::time, (e ->> 'end_time')::time,
         nullif(btrim(e ->> 'title'), '')
  from jsonb_array_elements(p_entries) e;

  return v_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- withdraw_uni_plan_submission(id): the caller withdraws their own pending submission.
-- ─────────────────────────────────────────────────────────────
create function public.withdraw_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.uni_plan_submissions set status = 'withdrawn'
  where id = p_id and status = 'pending' and student_id = public.current_student_id();
  if not found then
    raise exception 'No pending submission of yours with this id.' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function public.submit_uni_plan(jsonb) from public, anon;
revoke execute on function public.withdraw_uni_plan_submission(bigint) from public, anon;
grant execute on function public.submit_uni_plan(jsonb) to authenticated;
grant execute on function public.withdraw_uni_plan_submission(bigint) to authenticated;
