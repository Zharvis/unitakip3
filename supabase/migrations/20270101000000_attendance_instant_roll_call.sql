-- ─────────────────────────────────────────────────────────────
-- Instant Roll call workflow:
--
-- 1. An open Roll call may start without a title (`title_id` nullable while `status = 'open'`).
--    Saving requires a title (`check (status = 'open' or title_id is not null)`), and a retired
--    title can never be assigned.
-- 2. `start_roll_call` accepts a null `p_title_id` so staff open a Roll call in one click and
--    pick its title from a dropdown inside the Roll call.
-- 3. `roll_call_summaries` left-joins `roll_call_titles` so untitled open Roll calls still show
--    in the overview and on Home.
-- ─────────────────────────────────────────────────────────────

-- 1. Nullable title_id while open; required once saved.
alter table public.roll_calls
  alter column title_id drop not null;

alter table public.roll_calls
  add constraint roll_calls_saved_requires_title
  check (status = 'open' or title_id is not null);

-- Enforce active title when title_id is set or changed, alongside existing lifecycle rules.
create or replace function public.roll_call_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.title_id is not null
     and (tg_op = 'INSERT' or new.title_id is distinct from old.title_id)
     and exists (select 1 from public.roll_call_titles where id = new.title_id and retired_at is not null) then
    raise exception 'A retired Roll call title can''t be assigned.' using errcode = 'invalid_parameter_value';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'open';
    new.started_by := auth.uid();
    new.started_at := now();
    new.saved_by := null;
    new.saved_at := null;
    return new;
  end if;

  new.started_by := old.started_by;
  new.started_at := old.started_at;
  if old.status = 'saved' and new.status <> 'saved' then
    raise exception 'A saved Roll call can''t be reopened.' using errcode = 'invalid_parameter_value';
  end if;
  if old.status = 'open' and new.status = 'saved' then
    new.saved_by := auth.uid();
    new.saved_at := now();
  else
    new.saved_by := old.saved_by;
    new.saved_at := old.saved_at;
  end if;
  return new;
end;
$$;

-- 2. Allow starting with a null title_id.
create or replace function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id   bigint;
  v_rows jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can start a Roll call.' using errcode = 'insufficient_privilege';
  end if;
  if p_title_id is not null
     and not exists (select 1 from public.roll_call_titles where id = p_title_id and retired_at is null) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  -- Each student once (first occurrence wins), inactive ones left out. An unknown id stays in, for the foreign key.
  select jsonb_agg(r.row) into v_rows
  from (
    select distinct on ((t.e ->> 'student_id')::bigint) t.e as row
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where not exists (select 1 from public.students s where s.id = (t.e ->> 'student_id')::bigint and not s.is_active)
    order by (t.e ->> 'student_id')::bigint, t.ord
  ) r;
  if v_rows is null then
    raise exception 'A Roll call needs at least one active student.' using errcode = 'no_data_found';
  end if;

  insert into public.roll_calls (title_id, scope_kind, scope_label)
  values (p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;

  insert into public.roll_call_students
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
  select v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

-- 3. Left-join titles so untitled open Roll calls appear in summaries.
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
  c.counts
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

-- 4. Replacing a Roll call's student roster and scope atomically (behind the filter control).
--    Students who remain keep their mark, note, authorship, and original Block snapshot; dropped
--    students leave; newly included active students enter unmarked with their Block snapshot.
create function public.set_roll_call_students(
  p_roll_call_id bigint,
  p_scope_kind text,
  p_scope_label text,
  p_students jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can change a Roll call''s students.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.roll_calls where id = p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;

  -- Each student once (first occurrence wins), inactive ones left out. An unknown id stays in, for the foreign key.
  select jsonb_agg(r.row) into v_rows
  from (
    select distinct on ((t.e ->> 'student_id')::bigint) t.e as row
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where not exists (select 1 from public.students s where s.id = (t.e ->> 'student_id')::bigint and not s.is_active)
    order by (t.e ->> 'student_id')::bigint, t.ord
  ) r;
  if v_rows is null then
    raise exception 'A Roll call needs at least one active student.' using errcode = 'no_data_found';
  end if;

  update public.roll_calls
  set scope_kind = p_scope_kind,
      scope_label = nullif(btrim(p_scope_label), '')
  where id = p_roll_call_id;

  delete from public.roll_call_students
  where roll_call_id = p_roll_call_id
    and student_id not in (
      select r.student_id from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    );

  insert into public.roll_call_students
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
  select p_roll_call_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
  on conflict (roll_call_id, student_id) do nothing;
end;
$$;

revoke execute on function public.set_roll_call_students(bigint, text, text, jsonb) from public, anon;
grant execute on function public.set_roll_call_students(bigint, text, text, jsonb) to authenticated;

