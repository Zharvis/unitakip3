-- ─────────────────────────────────────────────────────────────
-- Uni plan submissions public_id rollout (#260, ADR 0015):
--
-- 1. Add public_id to public.uni_plan_submissions.
-- 2. Backfill existing submissions cleanly without triggering audit_log writes.
-- 3. Enforce NOT NULL, Crockford Base32 CHECK, UNIQUE index, and insert/immutability triggers.
-- 4. Rewrite legacy numeric /submissions/<id> links in notifications and
--    scheduled_notifications.
-- ─────────────────────────────────────────────────────────────

alter table public.uni_plan_submissions
  add column public_id text;

comment on column public.uni_plan_submissions.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in URLs (ADR 0015).';

alter table public.uni_plan_submissions disable trigger write_audit_log;

do $$
declare
  v_row       record;
  v_candidate text;
begin
  for v_row in select id from public.uni_plan_submissions where public_id is null loop
    loop
      v_candidate := public.generate_public_id();
      exit when not exists (select 1 from public.uni_plan_submissions where public_id = v_candidate);
    end loop;
    update public.uni_plan_submissions set public_id = v_candidate where id = v_row.id;
  end loop;
end $$;

alter table public.uni_plan_submissions enable trigger write_audit_log;

alter table public.uni_plan_submissions
  alter column public_id set not null,
  add constraint uni_plan_submissions_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$');

create unique index uni_plan_submissions_public_id_idx on public.uni_plan_submissions (public_id);

create trigger uni_plan_submissions_assign_public_id
  before insert on public.uni_plan_submissions
  for each row execute function public.assign_public_id();

create trigger uni_plan_submissions_prevent_public_id_update
  before update on public.uni_plan_submissions
  for each row execute function public.prevent_public_id_update();

select public.rewrite_entity_notification_links('/submissions', 'public.uni_plan_submissions');
