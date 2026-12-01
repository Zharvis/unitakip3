-- Duties' managed list of Duty areas:
-- - One seeded default Duty area ('General', is_default = true) always exists; admins can rename
--   and reorder it, never delete it or move is_default.
-- - Staff read duty_areas; only admins write or call move_duty_area / delete_duty_area;
--   anon / pending / Student accounts see nothing and cannot write or call RPCs.
-- - Every duty_type belongs to exactly one duty_area (defaulting to the default area on insert).
-- - move_duty_type() reorders strictly within a duty_type's area.
-- - delete_duty_area() atomically moves all Duty types (active and retired) to the end of the
--   default area preserving relative order, deletes the area, and audits everything.
-- - my_duties() and publish_duty_plan_draft() follow canonical (area.position, duty_type.position).

-- Clear any seeded duty plans in this test's rolled-back transaction so singleton slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

-- 1. Seeded default area exists and is unique.
select pg_temp.assert_eq(
  (select count(*) from public.duty_areas where is_default),
  1::bigint,
  'exactly one seeded default duty_area exists'
);
select pg_temp.remember('default_area', (select id from public.duty_areas where is_default));
select pg_temp.assert_eq(
  (select name from public.duty_areas where id = pg_temp.fx('default_area')),
  'General',
  'seeded default duty_area starts named General'
);

-- Fixture student + linked Student account for RLS and my_duties() checks.
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Area'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

create function pg_temp.sees_duty_areas() returns boolean language sql stable
as $$
  select exists (select 1 from public.duty_areas where id = pg_temp.fx('default_area'))
$$;

-- 2. RLS & RPC access boundaries.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.duty_areas', 'anon cannot read duty_areas', '42501');
select pg_temp.assert_raises($$ select public.move_duty_area(pg_temp.fx('default_area'), true) $$,
  'anon cannot call move_duty_area', '42501');
select pg_temp.assert_raises($$ select public.delete_duty_area(pg_temp.fx('default_area')) $$,
  'anon cannot call delete_duty_area', '42501');

select pg_temp.act_as_pending();
select pg_temp.assert(not pg_temp.sees_duty_areas(), 'pending user sees no duty_areas');
select pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('Hacked') $$,
  'pending user cannot insert duty_areas', '42501');
select pg_temp.assert_raises($$ select public.move_duty_area(pg_temp.fx('default_area'), true) $$,
  'pending user cannot call move_duty_area', '42501');
select pg_temp.assert_raises($$ select public.delete_duty_area(pg_temp.fx('default_area')) $$,
  'pending user cannot call delete_duty_area', '42501');

select pg_temp.act_as_student_role();
select pg_temp.assert(not pg_temp.sees_duty_areas(), 'unlinked student sees no duty_areas');

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert(not pg_temp.sees_duty_areas(), 'linked Student account sees no duty_areas');
select pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('Hacked') $$,
  'linked Student account cannot insert duty_areas', '42501');
select pg_temp.assert_raises($$ select public.move_duty_area(pg_temp.fx('default_area'), true) $$,
  'linked Student account cannot call move_duty_area', '42501');
select pg_temp.assert_raises($$ select public.delete_duty_area(pg_temp.fx('default_area')) $$,
  'linked Student account cannot call delete_duty_area', '42501');

select pg_temp.act_as_staff();
select pg_temp.assert(pg_temp.sees_duty_areas(), 'staff read duty_areas');
select pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('Hacked') $$,
  'staff cannot insert duty_areas', '42501');
update public.duty_areas set name = 'Hacked' where id = pg_temp.fx('default_area');
select pg_temp.assert_eq(
  (select name from public.duty_areas where id = pg_temp.fx('default_area')),
  'General',
  'staff cannot update duty_areas'
);
select pg_temp.assert_raises($$ select public.move_duty_area(pg_temp.fx('default_area'), true) $$,
  'staff cannot call move_duty_area', '42501');
select pg_temp.assert_raises($$ select public.delete_duty_area(pg_temp.fx('default_area')) $$,
  'staff cannot call delete_duty_area', '42501');

-- 3. Admin CRUD, validation constraints, and default-area protection.
select pg_temp.act_as_admin() as admin \gset

select pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('   ') $$,
  'blank area name is refused', '23514');
select pg_temp.assert_raises(format($$ insert into public.duty_areas (name) values (%L) $$, repeat('x', 121)),
  'area name over 120 chars is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('  GENERAL  ') $$,
  'duplicate area name differing only by case/whitespace is refused', '23505');
select pg_temp.assert_raises($$ insert into public.duty_areas (name, is_default) values (pg_temp.unique_name('Second default'), true) $$,
  'inserting a second default duty_area is refused', '23505');

-- Default area cannot be deleted or stripped of is_default, but can be renamed and reordered.
select pg_temp.assert_raises($$ delete from public.duty_areas where id = pg_temp.fx('default_area') $$,
  'direct delete of default duty_area is refused', '23001');
select pg_temp.assert_raises($$ select public.delete_duty_area(pg_temp.fx('default_area')) $$,
  'delete_duty_area refuses the default area', '23001');
select pg_temp.assert_raises($$ update public.duty_areas set is_default = false where id = pg_temp.fx('default_area') $$,
  'clearing is_default on default area is refused', '23001');
select pg_temp.assert_raises($$ select public.delete_duty_area(-1) $$,
  'delete_duty_area rejects unknown id', '22023');

update public.duty_areas set name = 'Common' where id = pg_temp.fx('default_area');
select pg_temp.assert_eq(
  (select name from public.duty_areas where id = pg_temp.fx('default_area')),
  'Common',
  'admin can rename the default duty_area'
);

insert into public.duty_areas (name, position) values (pg_temp.unique_name('Kitchen'), 10);
select pg_temp.remember('kitchen_area', (select max(id) from public.duty_areas));
insert into public.duty_areas (name, position) values (pg_temp.unique_name('Hallway'), 20);
select pg_temp.remember('hallway_area', (select max(id) from public.duty_areas));

-- Cannot flip non-default area to default either.
select pg_temp.assert_raises(
  $$ update public.duty_areas set is_default = true where id = pg_temp.fx('kitchen_area') $$,
  'setting is_default on non-default area is refused',
  '23001'
);

-- Reordering areas (including moving default area).
select pg_temp.assert_eq(public.move_duty_area(pg_temp.fx('hallway_area'), false), false,
  'last duty_area cannot move down');
select pg_temp.assert_eq(public.move_duty_area(pg_temp.fx('hallway_area'), true), true,
  'hallway_area moves above kitchen_area');
select pg_temp.assert(
  (select position from public.duty_areas where id = pg_temp.fx('hallway_area'))
    < (select position from public.duty_areas where id = pg_temp.fx('kitchen_area')),
  'hallway_area now precedes kitchen_area'
);
select pg_temp.assert_eq(public.move_duty_area(pg_temp.fx('default_area'), false), true,
  'default duty_area can be reordered down');
select pg_temp.assert_raises($$ select public.move_duty_area(-1, true) $$,
  'move_duty_area rejects unknown id', '22023');

-- 4. Duty types default to default area on insert, accept explicit area_id, and reorder within area only.
insert into public.duty_types (name, code, position)
  values (pg_temp.unique_name('Default Duty'), 'DD1', 1);
select pg_temp.remember('dt_default', (select max(id) from public.duty_types));
select pg_temp.assert_eq(
  (select area_id from public.duty_types where id = pg_temp.fx('dt_default')),
  pg_temp.fx('default_area'),
  'new duty_type without area_id defaults to default duty_area'
);

insert into public.duty_types (name, code, area_id, position) values
  (pg_temp.unique_name('Kitchen One'), 'K1', pg_temp.fx('kitchen_area'), 1);
select pg_temp.remember('dt_k1', (select max(id) from public.duty_types));
insert into public.duty_types (name, code, area_id, position) values
  (pg_temp.unique_name('Kitchen Two'), 'K2', pg_temp.fx('kitchen_area'), 2);
select pg_temp.remember('dt_k2', (select max(id) from public.duty_types));
insert into public.duty_types (name, code, area_id, position) values
  (pg_temp.unique_name('Kitchen Retired'), 'KR', pg_temp.fx('kitchen_area'), 3);
select pg_temp.remember('dt_kr', (select max(id) from public.duty_types));
select public.retire_duty_type(pg_temp.fx('dt_kr'), true);

insert into public.duty_types (name, code, area_id, position) values
  (pg_temp.unique_name('Hallway One'), 'H1', pg_temp.fx('hallway_area'), 1);
select pg_temp.remember('dt_h1', (select max(id) from public.duty_types));

-- Within-area reorder stops at area top/bottom even though other areas exist.
select pg_temp.assert_eq(public.move_duty_type(pg_temp.fx('dt_k1'), true), false,
  'first duty_type in kitchen_area cannot move up into another area');
select pg_temp.assert_eq(public.move_duty_type(pg_temp.fx('dt_k2'), true), true,
  'second duty_type in kitchen_area moves above first within same area');
select pg_temp.assert(
  (select position from public.duty_types where id = pg_temp.fx('dt_k2'))
    < (select position from public.duty_types where id = pg_temp.fx('dt_k1')),
  'dt_k2 now precedes dt_k1 inside kitchen_area'
);

-- 5. my_duties() and publish_duty_plan_draft() follow canonical (area.position, duty_type.position) order.
--    Current area order: hallway_area < default_area < kitchen_area.
--    Assign Ada to dt_k1 (kitchen_area, pos 2), dt_default (default_area), dt_h1 (hallway_area).
select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('plan1', public.create_duty_plan_draft(null, 'Area Order Test'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan1'), pg_temp.fx('dt_k1'),      pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('dt_default'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('dt_h1'),      pg_temp.fx('ada'));
select public.publish_duty_plan_draft() as pub1 \gset

select pg_temp.assert_eq(
  (:'pub1'::jsonb -> 'changed_students' -> 0 -> 'duty_type_ids'),
  jsonb_build_array(pg_temp.fx('dt_h1'), pg_temp.fx('dt_default'), pg_temp.fx('dt_k1')),
  'publish_duty_plan_draft orders student duties by (area.position, duty_type.position)'
);

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('dt_h1')), (pg_temp.fx('dt_default')), (pg_temp.fx('dt_k1')) $$,
  'my_duties() returns student duties in canonical (area.position, duty_type.position) order'
);

-- Reordering hallway_area below default_area flips Ada's my_duties() order immediately.
select pg_temp.act_as(:'admin'::uuid);
select public.move_duty_area(pg_temp.fx('hallway_area'), false);
select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('dt_default')), (pg_temp.fx('dt_h1')), (pg_temp.fx('dt_k1')) $$,
  'reordering duty_areas immediately updates my_duties() order'
);

-- 6. delete_duty_area() moves all active & retired Duty types to end of default area preserving relative order
--    (dt_k2, dt_k1, dt_kr) and audits both the area deletion and duty_type updates.
select pg_temp.act_as(:'admin'::uuid);
select coalesce(max(id), 0) as mark_del from public.audit_log \gset

select pg_temp.assert_eq(
  public.delete_duty_area(pg_temp.fx('kitchen_area')),
  3,
  'delete_duty_area returns count of moved active + retired duty_types'
);
select pg_temp.assert(
  not exists (select 1 from public.duty_areas where id = pg_temp.fx('kitchen_area')),
  'deleted duty_area no longer exists'
);
select pg_temp.assert_rows(
  $$
    select id
    from public.duty_types
    where id in (pg_temp.fx('dt_default'), pg_temp.fx('dt_k2'), pg_temp.fx('dt_k1'), pg_temp.fx('dt_kr'))
      and area_id = pg_temp.fx('default_area')
    order by position, name, id
  $$,
  $$
    values
      (pg_temp.fx('dt_default')),
      (pg_temp.fx('dt_k2')),
      (pg_temp.fx('dt_k1')),
      (pg_temp.fx('dt_kr'))
  $$,
  'moved active and retired duty_types append to default area in preserved relative order'
);

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark_del'::bigint and table_name = 'duty_areas' and row_id = pg_temp.fx('kitchen_area') and action = 'delete' and actor_id = :'admin'::uuid),
  1::bigint,
  'delete_duty_area audits duty_areas deletion attributed to admin'
);
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark_del'::bigint and table_name = 'duty_types' and action = 'update' and actor_id = :'admin'::uuid),
  3::bigint,
  'delete_duty_area audits each moved duty_type update attributed to admin'
);
