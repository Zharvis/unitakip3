-- ─────────────────────────────────────────────────────────────
-- Duty type short codes (Spec #147, Ticket #148).
--
-- Adds a required, unique short code (1–4 uppercase Unicode alphanumeric characters without
-- spaces) to public.duty_types:
-- 1. Backfills any existing rows deterministically and collision-free in canonical display order
--    (position, name, id) without rewriting authorship or adding noisy migration audit entries.
-- 2. Enforces trimmed, uppercase, 1–4 non-whitespace Unicode alphanumeric characters via CHECK.
-- 3. Enforces case-insensitive uniqueness across ALL Duty types (active and retired) so a
--    retired Duty type's code in historical rounds can never collide with a new Duty type.
-- ─────────────────────────────────────────────────────────────

-- 1. Add nullable column first so existing rows can be backfilled before NOT NULL.
alter table public.duty_types
  add column code text;

comment on column public.duty_types.code is
  'Required unique 1–4 character uppercase alphanumeric short code (e.g. AB, YK, LO) used in dense staff views.';

-- 2. Deterministic collision-free code generator for migration backfill (internal owner-only helper).
create function public.duty_type_backfill_code(p_name text, p_taken text[] default '{}')
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_words text[];
  v_base text;
  v_taken text[];
  v_suffix text;
  v_candidate text;
  v_n int;
begin
  select array_agg(r.m[1] order by r.ord)
  into v_words
  from regexp_matches(coalesce(p_name, ''), '[[:alnum:]]+', 'g') with ordinality as r(m, ord);

  if v_words is null or cardinality(v_words) = 0 then
    v_base := 'D';
  elsif cardinality(v_words) >= 2 then
    select left(string_agg(left(upper(u.w), 1), '' order by u.ord), 4)
    into v_base
    from unnest(v_words[1:4]) with ordinality as u(w, ord);
  else
    v_base := left(upper(v_words[1]), 2);
  end if;

  select coalesce(array_agg(lower(btrim(c, E' \t\r\n'))), '{}')
  into v_taken
  from unnest(coalesce(p_taken, '{}')) as c;

  if not (lower(v_base) = any(v_taken)) then
    return v_base;
  end if;

  for v_n in 2..9999 loop
    v_suffix := v_n::text;
    v_candidate := left(v_base, greatest(0, 4 - char_length(v_suffix))) || v_suffix;
    if not (lower(v_candidate) = any(v_taken)) then
      return v_candidate;
    end if;
  end loop;

  raise exception 'Could not generate a unique short code for Duty type "%".', p_name
    using errcode = 'program_limit_exceeded';
end;
$$;

revoke execute on function public.duty_type_backfill_code(text, text[]) from public, anon, authenticated;

-- 3. Backfill existing Duty types in canonical display order without mutating authorship or History.
alter table public.duty_types disable trigger set_authorship;
alter table public.duty_types disable trigger write_audit_log;

do $$
declare
  v_row record;
  v_taken text[] := '{}';
  v_code text;
begin
  for v_row in
    select id, name
    from public.duty_types
    where code is null
    order by position, name, id
  loop
    v_code := public.duty_type_backfill_code(v_row.name, v_taken);
    update public.duty_types set code = v_code where id = v_row.id;
    v_taken := array_append(v_taken, lower(v_code));
  end loop;
end;
$$;

alter table public.duty_types enable trigger set_authorship;
alter table public.duty_types enable trigger write_audit_log;

-- 4. Enforce required uppercase 1–4 non-whitespace Unicode alphanumeric code and case-insensitive
--    uniqueness across both active and retired Duty types.
alter table public.duty_types
  alter column code set not null,
  add constraint duty_types_code_check check (
    code = btrim(code, E' \t\r\n')
    and code = upper(code)
    and char_length(code) between 1 and 4
    and code ~ '^[[:alnum:]]{1,4}$'
  );

create unique index duty_types_code_ci_idx
  on public.duty_types (lower(code));
