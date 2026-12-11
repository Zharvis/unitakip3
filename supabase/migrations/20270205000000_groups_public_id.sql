-- ─────────────────────────────────────────────────────────────
-- Groups & Clubs public_id rollout (#259, ADR 0015):
--
-- 1. Add public_id to public.groups (covering both Groups and Clubs per ADR 0001).
-- 2. Backfill existing groups and clubs cleanly with unique 6-char lowercase Crockford Base32 IDs.
-- 3. Enforce NOT NULL, Crockford Base32 CHECK, UNIQUE index, and insert/immutability triggers.
-- 4. Rewrite legacy numeric /groups/<id> and /clubs/<id> links in notifications and
--    scheduled_notifications.
-- ─────────────────────────────────────────────────────────────

alter table public.groups
  add column public_id text;

comment on column public.groups.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in URLs (ADR 0015).';

do $$
declare
  v_row       record;
  v_candidate text;
begin
  for v_row in select id from public.groups where public_id is null loop
    loop
      v_candidate := public.generate_public_id();
      exit when not exists (select 1 from public.groups where public_id = v_candidate);
    end loop;
    update public.groups set public_id = v_candidate where id = v_row.id;
  end loop;
end $$;

alter table public.groups
  alter column public_id set not null,
  add constraint groups_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$');

create unique index groups_public_id_idx on public.groups (public_id);

create trigger groups_assign_public_id
  before insert on public.groups
  for each row execute function public.assign_public_id();

create trigger groups_prevent_public_id_update
  before update on public.groups
  for each row execute function public.prevent_public_id_update();

select public.rewrite_entity_notification_links('/groups', 'public.groups');
select public.rewrite_entity_notification_links('/clubs', 'public.groups');
