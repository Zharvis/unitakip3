-- ─────────────────────────────────────────────────────────────
-- Duty plans public_id rollout (#261, ADR 0015):
--
-- 1. Add public_id to public.duty_plans.
-- 2. Backfill existing plans cleanly without tripping duty_plans_guard or mutating authorship.
-- 3. Enforce NOT NULL, Crockford Base32 CHECK, UNIQUE index, and insert/immutability triggers.
-- 4. Rewrite legacy numeric /duties/<id> links in notifications and scheduled_notifications.
-- ─────────────────────────────────────────────────────────────

alter table public.duty_plans
  add column public_id text;

comment on column public.duty_plans.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in URLs (ADR 0015).';

alter table public.duty_plans disable trigger duty_plans_guard;
alter table public.duty_plans disable trigger set_authorship;

do $$
declare
  v_row       record;
  v_candidate text;
begin
  for v_row in select id from public.duty_plans where public_id is null loop
    loop
      v_candidate := public.generate_public_id();
      exit when not exists (select 1 from public.duty_plans where public_id = v_candidate);
    end loop;
    update public.duty_plans set public_id = v_candidate where id = v_row.id;
  end loop;
end $$;

alter table public.duty_plans enable trigger duty_plans_guard;
alter table public.duty_plans enable trigger set_authorship;

alter table public.duty_plans
  alter column public_id set not null,
  add constraint duty_plans_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$');

create unique index duty_plans_public_id_idx on public.duty_plans (public_id);

create trigger duty_plans_assign_public_id
  before insert on public.duty_plans
  for each row execute function public.assign_public_id();

create trigger duty_plans_prevent_public_id_update
  before update on public.duty_plans
  for each row execute function public.prevent_public_id_update();

select public.rewrite_entity_notification_links('/duties', 'public.duty_plans');
