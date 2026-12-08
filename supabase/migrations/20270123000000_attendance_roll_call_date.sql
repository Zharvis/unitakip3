-- ─────────────────────────────────────────────────────────────
-- Manual Roll call date editing by Staff (docs/CONTEXT.md, "Roll call"):
--
-- Instant Roll call creation still always starts now (`INSERT` sets `started_at := now()`).
-- On `UPDATE`, Staff (never Roll call takers) may change `started_at` on both open and saved Roll
-- calls to backdate past Roll calls, provided it is not null and its facility-local calendar day
-- (`Europe/Berlin`) is not in the future. `started_by` remains unchanged.
-- ─────────────────────────────────────────────────────────────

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

  if new.started_at is distinct from old.started_at then
    if not public.is_staff() then
      raise exception 'Only staff can change a Roll call date.' using errcode = 'insufficient_privilege';
    end if;
    if new.started_at is null then
      raise exception 'Roll call date is required.' using errcode = 'invalid_parameter_value';
    end if;
    if (new.started_at at time zone 'Europe/Berlin')::date > (now() at time zone 'Europe/Berlin')::date then
      raise exception 'A Roll call date can''t be in the future.' using errcode = 'invalid_parameter_value';
    end if;
  end if;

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
