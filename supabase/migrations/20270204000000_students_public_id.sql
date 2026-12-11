-- ─────────────────────────────────────────────────────────────
-- Students public_id rollout (#258, ADR 0015):
--
-- 1. Add public_id to public.students and grant column-level SELECT to authenticated.
-- 2. Backfill existing students cleanly without touching updated_at or audit_log.
-- 3. Enforce NOT NULL, Crockford Base32 CHECK, UNIQUE index, and insert/immutability triggers.
-- 4. Rewrite legacy numeric /students/<id> and /attendance/students/<id> links in
--    notifications and scheduled_notifications.
-- ─────────────────────────────────────────────────────────────

alter table public.students
  add column public_id text;

comment on column public.students.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in URLs (ADR 0015).';

-- public.students uses column-level SELECT grants for authenticated (20261118000000_student_accounts.sql).
grant select (public_id) on public.students to authenticated;

alter table public.students disable trigger students_touch;
alter table public.students disable trigger write_student_audit;

do $$
declare
  v_row       record;
  v_candidate text;
begin
  for v_row in select id from public.students where public_id is null loop
    loop
      v_candidate := public.generate_public_id();
      exit when not exists (select 1 from public.students where public_id = v_candidate);
    end loop;
    update public.students set public_id = v_candidate where id = v_row.id;
  end loop;
end $$;

alter table public.students enable trigger students_touch;
alter table public.students enable trigger write_student_audit;

alter table public.students
  alter column public_id set not null,
  add constraint students_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$');

create unique index students_public_id_idx on public.students (public_id);

create trigger students_assign_public_id
  before insert on public.students
  for each row execute function public.assign_public_id();

create trigger students_prevent_public_id_update
  before update on public.students
  for each row execute function public.prevent_public_id_update();

select public.rewrite_entity_notification_links('/students', 'public.students');
select public.rewrite_entity_notification_links('/attendance/students', 'public.students');
