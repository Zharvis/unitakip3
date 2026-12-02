-- ─────────────────────────────────────────────────────────────
-- Roll call mark codes (docs/CONTEXT.md, "Roll call mark"; spec #181, ticket #182).
--
-- Every Roll call mark gets a required short code: 1–2 lowercase Unicode letters or digits, no
-- spaces, unique across all marks (retired ones included, so an old Roll call never shows two marks
-- with the same code). Wherever a mark appears, every mark but present and absent shows its code.
--
-- 1. Backfills present → p, absent → a, excused → e, then every other mark in list order with the
--    app's suggestion (modules/attendance/marking.ts, suggestMarkCode): the name's first letter,
--    else its first two letters (the initials of a name of two or more words); when both are
--    taken, the first free letter-and-digit or two-character code. Authorship and History are left
--    alone: the backfill isn't anyone's change.
-- 2. Checks the format and uniqueness in the database. The format is the app's rule
--    (modules/attendance/marking.ts, markCode): 1–2 characters, each a letter (\p{L}) or decimal
--    digit (\p{Nd}), unchanged by lowercasing, composed (NFC) so a look-alike spelling of a code
--    (a decomposed letter, conjoining jamo) can't get past uniqueness. Under an ICU collation
--    `[[:alnum:]]` is exactly \p{L} plus \p{Nd}, and ICU's lowercasing is the app's; the check names
--    the collation ("und-x-icu") so it holds whatever the database's default collation is.
-- ─────────────────────────────────────────────────────────────

alter table public.roll_call_marks
  add column code text;

comment on column public.roll_call_marks.code is
  'Required unique 1–2 character lowercase letters-or-digits short code (e.g. p, a, e, kr), shown for every mark but present and absent.';

-- 1. Backfill, without touching authorship or writing History.
alter table public.roll_call_marks disable trigger set_authorship;
alter table public.roll_call_marks disable trigger write_audit_log;

update public.roll_call_marks
set code = case key when 'present' then 'p' when 'absent' then 'a' when 'excused' then 'e' end
where key is not null;

do $$
declare
  v_row record;
  v_taken text[];
  v_words text[];
  v_first text;
  v_candidates text[];
  v_code text;
  v_alnum text[] := regexp_split_to_array('abcdefghijklmnopqrstuvwxyz0123456789', '');
  v_x text;
  v_y text;
begin
  select coalesce(array_agg(code), '{}') into v_taken from public.roll_call_marks where code is not null;

  for v_row in
    select id, name from public.roll_call_marks where code is null order by position, name, id
  loop
    select array_agg(r.m[1] order by r.ord)
    into v_words
    from regexp_matches(normalize(lower(v_row.name collate "und-x-icu"), nfc), '[[:alnum:]]+', 'g') with ordinality as r(m, ord);

    v_candidates := '{}';
    if v_words is not null and cardinality(v_words) > 0 then
      v_first := left(v_words[1], 1);
      v_candidates := array[
        v_first,
        case when cardinality(v_words) >= 2 then v_first || left(v_words[2], 1) else left(v_words[1], 2) end
      ];
      -- Neither free: the first letter with a digit.
      foreach v_x in array v_alnum[27:36] loop
        v_candidates := v_candidates || (v_first || v_x);
      end loop;
    end if;

    v_code := null;
    foreach v_x in array v_candidates loop
      if not (v_x = any(v_taken)) then
        v_code := v_x;
        exit;
      end if;
    end loop;

    -- Still nothing: the first free one character, then two characters, of a–z, 0–9.
    if v_code is null then
      foreach v_x in array v_alnum loop
        if not (v_x = any(v_taken)) then
          v_code := v_x;
          exit;
        end if;
      end loop;
    end if;
    if v_code is null then
      <<search>>
      foreach v_x in array v_alnum loop
        foreach v_y in array v_alnum loop
          if not ((v_x || v_y) = any(v_taken)) then
            v_code := v_x || v_y;
            exit search;
          end if;
        end loop;
      end loop;
    end if;

    if v_code is null then
      raise exception 'Could not find a free code for the Roll call mark "%".', v_row.name
        using errcode = 'program_limit_exceeded';
    end if;

    update public.roll_call_marks set code = v_code where id = v_row.id;
    v_taken := v_taken || v_code;
  end loop;
end;
$$;

alter table public.roll_call_marks enable trigger set_authorship;
alter table public.roll_call_marks enable trigger write_audit_log;

-- 2. Required, 1–2 lowercase letters or digits, composed, unique across active and retired marks.
alter table public.roll_call_marks
  alter column code set not null,
  add constraint roll_call_marks_code_check check (
    code is nfc normalized
    and code = lower(code collate "und-x-icu")
    and code collate "und-x-icu" ~ '^[[:alnum:]]{1,2}$'
  );

create unique index roll_call_marks_code_idx on public.roll_call_marks (code);
