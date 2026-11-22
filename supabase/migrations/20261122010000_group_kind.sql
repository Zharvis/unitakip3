-- Clubs (see docs/CONTEXT.md, "Club", and docs/adr/0001-clubs-share-the-group-model.md).
--
-- Clubs live in the group tables, told apart by a kind. Every existing row is a Group. The kind is
-- fixed at creation: switching means recreating it. Membership, plan entries, RLS, authorship and
-- the audit log are shared, so Clubs inherit all of them unchanged.

create type public.group_kind as enum ('group', 'club');

alter table public.groups add column kind public.group_kind not null default 'group';

create function public.keep_group_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind then
    raise exception 'A Group can''t become a Club or the other way round; recreate it instead.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger keep_group_kind
  before update of kind on public.groups
  for each row execute function public.keep_group_kind();

revoke execute on function public.keep_group_kind() from public, anon, authenticated;

create index groups_kind_name_idx on public.groups (kind, name);
