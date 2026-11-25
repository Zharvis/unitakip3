-- Core Announcements (#123): in-place editing (with immutable audience) and removal for Staff.

-- Prevent changing an Announcement's audience after creation; recreating it notifies the new audience.
create function public.keep_announcement_audience()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.audience_type is distinct from old.audience_type
     or new.group_id is distinct from old.group_id then
    raise exception 'An Announcement''s audience can''t be changed after it is posted.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger keep_announcement_audience
  before update on public.announcements
  for each row execute function public.keep_announcement_audience();

revoke execute on function public.keep_announcement_audience() from public, anon, authenticated;

-- Allow any Staff member (`staff` or `admin`) to edit or remove any Announcement;
-- Student accounts, pending Users, and anon remain denied.
grant update, delete on public.announcements to authenticated;

create policy "staff update" on public.announcements
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

create policy "staff delete" on public.announcements
  for delete to authenticated
  using ((select public.is_staff()));
