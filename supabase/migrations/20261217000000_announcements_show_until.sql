-- Core Announcements (#125, ADR 0006): optional facility-local (`Europe/Berlin`) "Show until"
-- expiry date, DST-safe active RLS filtering, and automatic Notification settling on expiry.

alter table public.announcements
  add column show_until date;

-- Supports expiry settling and active-date scans without indexing indefinite Announcements.
create index announcements_show_until_idx
  on public.announcements (show_until)
  where show_until is not null;

-- Reject a past Europe/Berlin calendar date on INSERT or whenever show_until is changed to a new
-- non-null value on UPDATE. Clearing show_until to null or keeping an unchanged date is allowed.
create function public.check_announcement_show_until()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.show_until is not null
     and (tg_op = 'INSERT' or new.show_until is distinct from old.show_until)
     and new.show_until < (now() at time zone 'Europe/Berlin')::date then
    raise exception 'An Announcement''s "Show until" date can''t be in the past.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_announcement_show_until() from public, anon, authenticated;

create trigger check_announcement_show_until
  before insert or update on public.announcements
  for each row execute function public.check_announcement_show_until();

-- Update active read policies so expired Announcements disappear immediately at facility midnight
-- in Europe/Berlin (DST-safe) for both Staff and Student accounts.
alter policy "staff read" on public.announcements
  using (
    (select public.is_staff())
    and (show_until is null or show_until >= (now() at time zone 'Europe/Berlin')::date)
  );

alter policy "student read" on public.announcements
  using (
    (select public.current_student_id()) is not null
    and (show_until is null or show_until >= (now() at time zone 'Europe/Berlin')::date)
    and (
      audience_type in ('everyone', 'all_students')
      or (
        audience_type = 'group'
        and exists (
          select 1
          from public.group_members gm
          where gm.group_id = announcements.group_id
            and gm.student_id = (select public.current_student_id())
        )
      )
    )
  );

-- Settles all still-unsettled Core Notifications for Announcements whose show_until date has
-- passed in Europe/Berlin facility time, without touching read_at or deleting Announcement rows.
create function public.settle_expired_announcement_notifications(
  p_at timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set settled_at = now()
    from public.announcements a
   where n.module = 'core'
     and n.settled_at is null
     and n.settle_key = 'announcement:' || a.id
     and a.show_until is not null
     and a.show_until < (coalesce(p_at, now()) at time zone 'Europe/Berlin')::date;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.settle_expired_announcement_notifications(timestamptz)
  from public, anon, authenticated;
grant execute on function public.settle_expired_announcement_notifications(timestamptz)
  to service_role;
