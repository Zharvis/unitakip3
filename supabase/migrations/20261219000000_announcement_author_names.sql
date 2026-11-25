-- Core Announcements: resolve author display names for active Announcements visible to the
-- signed-in viewer without requiring a service-role admin client on inbox page loads.

create function public.announcement_author_names(p_announcement_ids bigint[])
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.id as user_id, p.full_name
  from public.announcements a
  join public.profiles p on p.id = a.created_by
  where a.id = any(p_announcement_ids)
    and (a.show_until is null or a.show_until >= (now() at time zone 'Europe/Berlin')::date)
    and (
      public.is_staff()
      or (
        public.current_student_id() is not null
        and (
          a.audience_type in ('everyone', 'all_students')
          or (
            a.audience_type = 'group'
            and exists (
              select 1
              from public.group_members gm
              where gm.group_id = a.group_id
                and gm.student_id = public.current_student_id()
            )
          )
        )
      )
    );
$$;

revoke execute on function public.announcement_author_names(bigint[]) from public, anon;
grant execute on function public.announcement_author_names(bigint[]) to authenticated;
