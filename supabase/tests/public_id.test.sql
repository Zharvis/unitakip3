-- Shared public_id foundation (ADR 0015): format, zero-bias Crockford Base32 alphabet,
-- privilege boundaries, collision-retry loop, exhaustion guard, immutability trigger, and
-- notification link rewriting.

-- 1. generate_public_id() generates valid 6-char lowercase Crockford Base32 strings (excluding i, l, o, u).
do $$
declare
  v_id text;
  v_seen text[] := '{}';
  i int;
begin
  for i in 1..200 loop
    v_id := public.generate_public_id();
    perform pg_temp.assert(v_id ~ '^[0-9a-hjkmnp-tv-z]{6}$', 'generated public_id matches lowercase Crockford Base32');
    perform pg_temp.assert(v_id !~ '[ilouA-Z]', 'generated public_id excludes i, l, o, u and uppercase');
    v_seen := array_append(v_seen, v_id);
  end loop;
  perform pg_temp.assert((select count(distinct x) from unnest(v_seen) x) > 190, 'generated public_ids vary randomly');
end $$;

-- 2. Privilege boundaries: anon cannot call generate_public_id(); authenticated cannot call trigger functions directly.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select public.generate_public_id()', 'anon cannot call generate_public_id', '42501');
select pg_temp.assert_raises('select public.assign_public_id()', 'anon cannot call assign_public_id', '42501');
select pg_temp.assert_raises('select public.prevent_public_id_update()', 'anon cannot call prevent_public_id_update', '42501');
select pg_temp.assert_raises($$ select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls') $$,
  'anon cannot call rewrite_entity_notification_links', '42501');

select pg_temp.act_as_staff();
select pg_temp.assert_raises('select public.assign_public_id()', 'authenticated cannot call assign_public_id', '42501');
select pg_temp.assert_raises('select public.prevent_public_id_update()', 'authenticated cannot call prevent_public_id_update', '42501');
select pg_temp.assert_raises($$ select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls') $$,
  'authenticated cannot call rewrite_entity_notification_links', '42501');

-- 3. Trigger behavior: auto-generation, explicit override, immutability, collision retry, and exhaustion.
select pg_temp.act_as_owner();

create temp table public_id_probe (
  id int primary key,
  public_id text not null unique check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'),
  label text not null default 'initial'
);

create trigger probe_assign_public_id
  before insert on pg_temp.public_id_probe
  for each row execute function public.assign_public_id();

create trigger probe_prevent_public_id_update
  before update on pg_temp.public_id_probe
  for each row execute function public.prevent_public_id_update();

insert into pg_temp.public_id_probe (id, public_id) values (1, 'aaaaaa');
insert into pg_temp.public_id_probe (id) values (2);

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' and public_id <> 'aaaaaa' from pg_temp.public_id_probe where id = 2),
  'assign_public_id populates a valid public_id when omitted'
);

-- Updating non-public_id columns succeeds; updating public_id is rejected.
update pg_temp.public_id_probe set label = 'updated' where id = 1;
select pg_temp.assert_eq((select label from pg_temp.public_id_probe where id = 1), 'updated',
  'updating other columns succeeds with immutability trigger');

select pg_temp.assert_raises(
  $$ update pg_temp.public_id_probe set public_id = 'cccccc' where id = 1 $$,
  'updating public_id is rejected by prevent_public_id_update', '23514'
);
select pg_temp.assert_raises(
  $$ update pg_temp.public_id_probe set public_id = null where id = 1 $$,
  'clearing public_id is rejected by prevent_public_id_update', '23514'
);

-- Collision retry: stub generate_public_id() in this rolled-back transaction to collide twice then yield 'bbbbbb'.
create or replace function public.generate_public_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_step int := coalesce(nullif(current_setting('test.gen_step', true), '')::int, 0) + 1;
begin
  perform set_config('test.gen_step', v_step::text, true);
  if current_setting('test.gen_mode', true) = 'exhaust' then
    return 'aaaaaa';
  end if;
  if v_step <= 2 then
    return 'aaaaaa';
  end if;
  return 'bbbbbb';
end;
$$;

select set_config('test.gen_step', '0', true);
select set_config('test.gen_mode', 'retry', true);
insert into pg_temp.public_id_probe (id) values (3);
select pg_temp.assert_eq((select public_id from pg_temp.public_id_probe where id = 3), 'bbbbbb',
  'assign_public_id retries on collision until unique');
select pg_temp.assert_eq(current_setting('test.gen_step', true), '3',
  'assign_public_id consumed 2 colliding attempts before succeeding on the 3rd');

-- Exhaustion after 20 collisions raises an error.
select set_config('test.gen_mode', 'exhaust', true);
select pg_temp.assert_raises(
  $$ insert into pg_temp.public_id_probe (id) values (4) $$,
  'assign_public_id raises when 20 attempts all collide', '23505'
);
