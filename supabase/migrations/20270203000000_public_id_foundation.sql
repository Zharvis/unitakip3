-- ─────────────────────────────────────────────────────────────
-- Shared public_id foundation (ADR 0015):
--
-- 1. public.generate_public_id(): 6-char lowercase Crockford Base32 string from CSPRNG bytes
--    (first 6 bytes of gen_random_uuid(), outside version/variant nibbles), zero modulo bias.
-- 2. public.assign_public_id() & public.prevent_public_id_update(): reusable BEFORE INSERT
--    collision-retry trigger and BEFORE UPDATE immutability trigger.
-- 3. public.rewrite_entity_notification_links(prefix, table): rewrites legacy /<prefix>/<id>
--    links in notifications & scheduled_notifications to public_id, preserving query/hash.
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

revoke execute on function public.generate_public_id() from public, anon, authenticated;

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
