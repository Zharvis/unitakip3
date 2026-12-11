-- ─────────────────────────────────────────────────────────────
-- Shared public_id foundation (ADR 0015) + Roll calls rollout (#257):
--
-- 1. public.generate_public_id(): 6-char lowercase Crockford Base32 string from CSPRNG bytes
--    (first 6 bytes of gen_random_uuid(), outside version/variant nibbles), zero modulo bias.
-- 2. public.assign_public_id() & public.prevent_public_id_update(): reusable BEFORE INSERT
--    collision-retry trigger and BEFORE UPDATE immutability trigger.
-- 3. public.rewrite_entity_notification_links(prefix, table): rewrites legacy /<prefix>/<id>
--    links in notifications & scheduled_notifications to public_id, preserving query/hash.
-- 4. public.roll_calls: adds public_id, backfills existing rows without touching authorship/audit,
--    enforces NOT NULL + CHECK + UNIQUE + triggers, updates roll_call_summaries view, and
--    rewrites /attendance/<id> notification links.
-- ─────────────────────────────────────────────────────────────

-- 1. Shared generator: 6 characters from lowercase Crockford Base32 (32 chars -> & 31, zero bias).
create function public.generate_public_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789abcdefghjkmnpqrstvwxyz';
  v_bytes    bytea := decode(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 'hex');
  v_out      text := '';
  i          int;
begin
  -- Bytes 0..5 are pure random bits in UUIDv4 (version is in byte 6, variant in byte 8).
  for i in 0..5 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, i) & 31) + 1, 1);
  end loop;
  return v_out;
end;
$$;

revoke execute on function public.generate_public_id() from public, anon;

-- 2. Reusable BEFORE INSERT trigger: populates new.public_id when omitted, retrying on collision.
create function public.assign_public_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate text;
  v_exists    boolean;
  i           int;
begin
  if new.public_id is not null then
    return new;
  end if;

  for i in 1..20 loop
    v_candidate := public.generate_public_id();
    execute format('select exists (select 1 from %I.%I where public_id = $1)', tg_table_schema, tg_table_name)
      into v_exists
      using v_candidate;
    if not v_exists then
      new.public_id := v_candidate;
      return new;
    end if;
  end loop;

  raise exception 'Could not allocate unique public_id for %.% after 20 attempts.', tg_table_schema, tg_table_name
    using errcode = 'unique_violation';
end;
$$;

revoke execute on function public.assign_public_id() from public, anon, authenticated;

-- Reusable BEFORE UPDATE trigger: prevents any modification to public_id.
create function public.prevent_public_id_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.public_id is distinct from old.public_id then
    raise exception 'public_id is immutable.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_public_id_update() from public, anon, authenticated;

-- 3. Internal helper to rewrite legacy numeric links in notifications & scheduled_notifications.
create function public.rewrite_entity_notification_links(p_prefix text, p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pattern        text := '^' || p_prefix || '/([1-9][0-9]*)(?:/|\?|#|$)';
  v_suffix_pattern text := '^' || p_prefix || '/[1-9][0-9]*(.*)$';
begin
  execute format(
    $sql$
      update public.notifications n
      set link = $1 || '/' || t.public_id || substring(n.link from $2)
      from %s t
      where n.link ~ $3
        and t.id = (substring(n.link from $3))::bigint
    $sql$,
    p_table
  ) using p_prefix, v_suffix_pattern, v_pattern;

  execute format(
    $sql$
      update public.scheduled_notifications sn
      set link = $1 || '/' || t.public_id || substring(sn.link from $2)
      from %s t
      where sn.link ~ $3
        and t.id = (substring(sn.link from $3))::bigint
    $sql$,
    p_table
  ) using p_prefix, v_suffix_pattern, v_pattern;
end;
$$;

revoke execute on function public.rewrite_entity_notification_links(text, regclass) from public, anon, authenticated;

-- 4. Roll calls: column, collision-safe backfill, constraints, triggers, view, and link rewrite.
alter table public.roll_calls
  add column public_id text;

comment on column public.roll_calls.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in URLs (ADR 0015).';

alter table public.roll_calls disable trigger set_authorship;
alter table public.roll_calls disable trigger write_roll_call_audit;

do $$
declare
  v_row       record;
  v_candidate text;
begin
  for v_row in select id from public.roll_calls where public_id is null loop
    loop
      v_candidate := public.generate_public_id();
      exit when not exists (select 1 from public.roll_calls where public_id = v_candidate);
    end loop;
    update public.roll_calls set public_id = v_candidate where id = v_row.id;
  end loop;
end $$;

alter table public.roll_calls enable trigger set_authorship;
alter table public.roll_calls enable trigger write_roll_call_audit;

alter table public.roll_calls
  alter column public_id set not null,
  add constraint roll_calls_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$');

create unique index roll_calls_public_id_idx on public.roll_calls (public_id);

create trigger roll_calls_assign_public_id
  before insert on public.roll_calls
  for each row execute function public.assign_public_id();

create trigger roll_calls_prevent_public_id_update
  before update on public.roll_calls
  for each row execute function public.prevent_public_id_update();

select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls');

-- Include rc.public_id in roll_call_summaries (appended at end so CREATE OR REPLACE VIEW succeeds).
create or replace view public.roll_call_summaries with (security_invoker = true) as
select
  rc.id,
  rc.title_id,
  t.name as title,
  rc.status,
  rc.scope_kind,
  rc.scope_label,
  rc.started_at,
  rc.started_by,
  p.full_name as started_by_name,
  rc.saved_at,
  c.total,
  c.unmarked,
  c.counts,
  rc.public_id
from public.roll_calls rc
left join public.roll_call_titles t on t.id = rc.title_id
left join public.profiles p on p.id = rc.started_by
cross join lateral (
  select
    count(*) as total,
    count(*) filter (where s.mark_id is null) as unmarked,
    coalesce((
      select jsonb_object_agg(m.mark_id::text, m.n)
      from (
        select mark_id, count(*) as n from public.roll_call_students
        where roll_call_id = rc.id and mark_id is not null group by mark_id
      ) m
    ), '{}'::jsonb) as counts
  from public.roll_call_students s
  where s.roll_call_id = rc.id
) c;

revoke all on public.roll_call_summaries from anon, authenticated;
grant select on public.roll_call_summaries to authenticated;
