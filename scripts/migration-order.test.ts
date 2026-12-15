import { describe, expect, it } from "vitest";
import { migrationOrderProblems, nextMigrationName } from "./migration-order.mjs";

const existing = [
  "20270203000000_public_id_foundation.sql",
  "20270203010000_attendance_roll_calls_public_id.sql",
  "20270207000000_duties_duty_plans_public_id.sql",
  "README.md",
];

// A new migration must sort after every migration already on the base, or `supabase db push`
// rejects it at deploy time.
describe("migrationOrderProblems", () => {
  it("accepts new migrations that sort after the latest existing one", () => {
    expect(
      migrationOrderProblems(existing, [
        "20270208000000_attendance_notes.sql",
        "20270209000000_attendance_notes_index.sql",
      ]),
    ).toEqual([]);
  });

  it.each([
    ["20261215093000_attendance_notes.sql", "does not sort after the latest existing migration (20270207000000)"],
    ["20270207000000_attendance_notes.sql", "does not sort after the latest existing migration (20270207000000)"],
    ["2027020800000_attendance_notes.sql", "not named <timestamp>_<id>_<what>.sql"],
  ])("reports %s", (file, problem) => {
    expect(migrationOrderProblems(existing, [file])).toEqual([expect.stringContaining(problem)]);
  });

  it("reports two new migrations sharing a timestamp", () => {
    expect(
      migrationOrderProblems(existing, ["20270208000000_attendance_a.sql", "20270208000000_duties_b.sql"]),
    ).toEqual(["20270208000000_duties_b.sql: timestamp 20270208000000 is also used by 20270208000000_attendance_a.sql"]);
  });
});

describe("nextMigrationName", () => {
  it.each([
    [existing, "20270208000000_attendance_notes.sql"],
    [["20270131000000_duties_x.sql", "20270130120000_duties_y.sql"], "20270201000000_attendance_notes.sql"],
  ])("names the migration the day after the latest one, at midnight", (files, expected) => {
    expect(nextMigrationName(files, "attendance_notes")).toBe(expected);
  });

  it.each(["notes", "attendance-notes"])("rejects %j as a name", (name) => {
    expect(() => nextMigrationName(existing, name)).toThrow("lowercase snake_case");
  });
});
