-- ─────────────────────────────────────────────────────────────
-- Roll calls public_id (ADR 0015, #257):
--
-- Adds public_id to public.roll_calls, backfills existing rows without touching authorship/audit,
-- enforces NOT NULL + CHECK + UNIQUE + triggers, updates roll_call_summaries view, and
-- rewrites /attendance/<id> notification links.
-- ─────────────────────────────────────────────────────────────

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
