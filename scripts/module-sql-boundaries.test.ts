import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, test } from "vitest";
import {
  checkCoreSqlTestBoundary,
  checkMigrationBoundary,
  MODULE_TABLES,
} from "./module-sql-boundaries.mjs";

const root = path.resolve(import.meta.dirname, "..");

describe("Module SQL boundaries", () => {
  it("lists every Module folder in MODULE_TABLES", () => {
    const moduleIds = readdirSync(path.join(root, "modules"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(Object.keys(MODULE_TABLES).sort()).toEqual(moduleIds);
  });

  it("enforces migration naming and ownership across supabase/migrations", () => {
    const migrationsDir = path.join(root, "supabase", "migrations");
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
    const violations = files.flatMap((file) =>
      checkMigrationBoundary(file, readFileSync(path.join(migrationsDir, file), "utf8")),
    );
    expect(violations).toEqual([]);
  });

  it("keeps Module SQL tests out of Core supabase/tests/*.test.sql", () => {
    const testsDir = path.join(root, "supabase", "tests");
    const files = readdirSync(testsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".test.sql"))
      .map((entry) => entry.name)
      .sort();
    const violations = files.flatMap((file) =>
      checkCoreSqlTestBoundary(file, readFileSync(path.join(testsDir, file), "utf8")),
    );
    expect(violations).toEqual([]);
  });

  test.each([
    {
      name: "Core migration touching Module table fails",
      filename: "20270208000000_foo.sql",
      sql: "alter table public.roll_calls add column note text;",
      expectViolation: true,
    },
    {
      name: "Unprefixed migration creating trigger on Module table fails",
      filename: "20270208000000_uni_plan_submissions_extra.sql",
      sql: "create trigger t before insert on public.uni_plan_submissions for each row execute function public.assign_public_id();",
      expectViolation: true,
    },
    {
      name: "Module migration altering Core table fails",
      filename: "20270208000000_attendance_extra.sql",
      sql: "alter table public.students add column foo text;",
      expectViolation: true,
    },
    {
      name: "Module migration altering another Module's table fails",
      filename: "20270208000000_duties_extra.sql",
      sql: "alter table public.roll_calls add column foo text;",
      expectViolation: true,
    },
    {
      name: "Pre-cutover migration is ignored",
      filename: "20261118020000_uni_plan_submissions.sql",
      sql: "create table public.uni_plan_submissions (id bigint);",
      expectViolation: false,
    },
    {
      name: "Prefixed Module migration targeting its own tables passes",
      filename: "20270208000000_duties_extra.sql",
      sql: "alter table public.duty_plans add column foo text;",
      expectViolation: false,
    },
    {
      name: "Core migration targeting Core table passes",
      filename: "20270208000000_students_extra.sql",
      sql: "alter table public.students add column foo text;",
      expectViolation: false,
    },
  ])("checkMigrationBoundary: $name", ({ filename, sql, expectViolation }) => {
    const violations = checkMigrationBoundary(filename, sql);
    expect(violations.length > 0).toBe(expectViolation);
  });

  test.each([
    {
      name: "Core SQL test querying Module table fails",
      filename: "some_core.test.sql",
      sql: "select count(*) from public.duty_plans;",
      expectViolation: true,
    },
    {
      name: "Module table name inside single-quoted or dollar-quoted string passes",
      filename: "public_id.test.sql",
      sql: "select pg_temp.assert_raises($$ select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls') $$, 'msg');",
      expectViolation: false,
    },
    {
      name: "Module table name inside SQL comment passes",
      filename: "access_by_role.test.sql",
      sql: "-- Schedules' settings: schedules/schedules_settings.test.sql\nselect count(*) from public.app_settings;",
      expectViolation: false,
    },
    {
      name: "Allowlisted Core test passes",
      filename: "clubs.test.sql",
      sql: "insert into public.group_schedule_entries (group_id) values (1);",
      expectViolation: false,
    },
  ])("checkCoreSqlTestBoundary: $name", ({ filename, sql, expectViolation }) => {
    const violations = checkCoreSqlTestBoundary(filename, sql);
    expect(violations.length > 0).toBe(expectViolation);
  });
});
