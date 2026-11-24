// The History module (lib/history.ts): its kinds, and how an audit entry reads.
import { describe, expect, test } from "vitest";
import {
  GROUP_KINDS,
  KINDS,
  STUDENT_KINDS,
  historyActionLabel,
  historyChanges,
  historySubject,
  historySummary,
  historyTableLabel,
  historyValue,
  membershipKind,
  type Action,
  type Names,
  type RowData,
  type Table,
} from "@/lib/history";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";

const i18n = createI18n(localeSettings("en"), en);
const names: Names = {
  student: (id) => `Student ${id}`,
  group: (id) => `Group ${id}`,
  location: (id) => `Location ${id}`,
  season: (id) => `Season ${id}`,
};

describe("historySummary", () => {
  test("a Travel time entry, which has no weekday or times, reads as its duration", () => {
    expect(historySummary("student_travel_time", { student_id: 1, travel_minutes: 45 }, i18n, names)).toBe("45 minutes");
  });

  test("a cleared Travel time reads as a dash", () => {
    expect(historySummary("student_travel_time", { student_id: 1, travel_minutes: null }, i18n, names)).toBe("—");
  });

  test("a Uni plan entry reads as its weekday, times and title", () => {
    expect(
      historySummary(
        "student_schedule_entries",
        { student_id: 1, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", title: "Analysis" },
        i18n,
        names,
      ),
    ).toBe("Monday 08:15–09:45 · Analysis");
  });

  test("a settings entry reads as Holiday mode and the Active season", () => {
    expect(historySummary("app_settings", { holiday_mode: true, active_season_id: 7 }, i18n, names)).toBe(
      "Holiday mode: on · Active season: Season 7",
    );
  });

  test("a settings entry without an Active season says none", () => {
    expect(historySummary("app_settings", { holiday_mode: false, active_season_id: null }, i18n, names)).toBe(
      "Holiday mode: off · Active season: none",
    );
  });

  test("a settings entry since the move to schedules_settings reads as before, bookkeeping left out", () => {
    expect(
      historySummary(
        "schedules_settings",
        { id: 1, holiday_mode: true, active_season_id: 7, uni_plans_expected_from: null, updated_at: "2026-11-24T10:00:00Z" },
        i18n,
        names,
      ),
    ).toBe("Holiday mode: on · Active season: Season 7 · Uni plans expected from: none");
  });

  test("a Holiday period reads as its name and days, or just its days", () => {
    expect(
      historySummary("holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03", name: "Christmas" }, i18n, names),
    ).toBe("Christmas, 2026-12-21 – 2027-01-03");
    expect(historySummary("holiday_periods", { id: 2, first_day: "2026-12-08", last_day: "2026-12-08", name: null }, i18n, names)).toBe(
      "2026-12-08",
    );
  });

  test("a settings entry with Uni plans expected from reads it as a date, or none", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    expect(
      historySummary(
        "app_settings",
        { holiday_mode: false, active_season_id: 7, uni_plans_expected_from: "2026-10-01" },
        dotted,
        names,
      ),
    ).toBe("Holiday mode: off · Active season: Season 7 · Uni plans expected from: 01.10.2026");
    expect(
      historySummary("app_settings", { holiday_mode: false, active_season_id: 7, uni_plans_expected_from: null }, i18n, names),
    ).toBe("Holiday mode: off · Active season: Season 7 · Uni plans expected from: none");
  });

  test("a Membership entry names the student and the Group it is about", () => {
    expect(historySummary("group_members", { student_id: 4, group_id: 3, group_kind: "group" }, i18n, names)).toBe(
      "Student 4 · Group: Group 3",
    );
  });

  test("a Membership entry of a deleted Club still says Club, from its own snapshot", () => {
    const withDeleted: Names = { ...names, group: (id) => `Deleted #${id}` };
    expect(historySummary("group_members", { student_id: 4, group_id: 5, group_kind: "club" }, i18n, withDeleted)).toBe(
      "Student 4 · Club: Deleted #5",
    );
  });

  test("an unknown table fails loudly", () => {
    expect(() => historySummary("nope" as Table, {}, i18n, names)).toThrow(/nope/);
  });
});

describe("historyValue", () => {
  test("Holiday mode reads as on or off", () => {
    expect(historyValue(i18n, names, "holiday_mode", true)).toBe("on");
    expect(historyValue(i18n, names, "holiday_mode", false)).toBe("off");
  });

  test("the Active season reads as its Season's name, or its fallback once deleted", () => {
    const withDeleted: Names = { ...names, season: (id) => (id === 9 ? "deleted #9" : `Season ${id}`) };
    expect(historyValue(i18n, withDeleted, "active_season_id", 7)).toBe("Season 7");
    expect(historyValue(i18n, withDeleted, "active_season_id", 9)).toBe("deleted #9");
  });

  test("no Active season reads as none, not a blank", () => {
    expect(historyValue(i18n, names, "active_season_id", null)).toBe("none");
  });
});

describe("KINDS", () => {
  test("settings and Holiday period entries share the settings kind", () => {
    // Entries from before the move to schedules_settings stay under app_settings.
    expect(KINDS.settings).toEqual(["schedules_settings", "app_settings", "holiday_periods"]);
  });

  test("Membership entries have their own kind, which a student filter offers", () => {
    expect(KINDS.memberships).toEqual(["group_members"]);
    expect(Object.values(KINDS).flat()).toContain("group_members");
    expect(STUDENT_KINDS).toContain("memberships");
  });

  test("a Group or Club filter lists its plan entries and its Membership changes", () => {
    expect(GROUP_KINDS.flatMap((k) => KINDS[k])).toEqual(["group_schedule_entries", "group_members"]);
  });

  test("a student filter doesn't offer settings", () => {
    expect(STUDENT_KINDS).not.toContain("settings");
  });
});

describe("historySubject", () => {
  test("settings entries belong to no student, Group or Club", () => {
    expect(historySubject("app_settings", { holiday_mode: true, active_season_id: null })).toBeNull();
    expect(historySubject("schedules_settings", { id: 1, holiday_mode: true, active_season_id: null })).toBeNull();
    expect(historySubject("holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03" })).toBeNull();
  });

  test("plan and student entries name what they belong to", () => {
    expect(historySubject("group_schedule_entries", { group_id: 3 })).toEqual({ type: "group", id: 3 });
    expect(historySubject("student_exceptions", { student_id: 4 })).toEqual({ type: "student", id: 4 });
  });

  test("a Membership entry belongs to both its student and its Group or Club, kind included", () => {
    expect(historySubject("group_members", { student_id: 4, group_id: 5, group_kind: "club" })).toEqual({
      type: "membership",
      student: 4,
      group: 5,
      kind: "club",
    });
  });
});

describe("Student record entries", () => {
  const ada = { student_id: 5, first_name: "Ada", last_name: "Lovelace", notes: null, is_active: true, outside_paused: false };
  const label = (action: Action, before: RowData | null, after: RowData | null) =>
    historyActionLabel(i18n, { table: "students", action, before, after });

  test("have their own kind, which a student filter offers", () => {
    expect(KINDS.students).toEqual(["students"]);
    expect(STUDENT_KINDS).toContain("students");
  });

  test("belong to their student", () => {
    expect(historySubject("students", ada)).toEqual({ type: "student", id: 5 });
  });

  test("read as the student's name from the snapshot, so a deleted student still has one", () => {
    expect(historySummary("students", ada, i18n, names)).toBe("Ada Lovelace");
  });

  test("mark an inactive or paused student", () => {
    expect(historySummary("students", { ...ada, is_active: false, outside_paused: true }, i18n, names)).toBe(
      "Ada Lovelace · inactive · uni plan paused",
    );
  });

  test("turning Outside paused on or off reads as paused / resumed", () => {
    expect(label("update", ada, { ...ada, outside_paused: true })).toBe("paused");
    expect(label("update", { ...ada, outside_paused: true }, ada)).toBe("resumed");
  });

  test("deactivating and reactivating read as such", () => {
    expect(label("update", ada, { ...ada, is_active: false })).toBe("deactivated");
    expect(label("update", { ...ada, is_active: false }, ada)).toBe("reactivated");
  });

  test("a name change reads as renamed", () => {
    expect(label("update", ada, { ...ada, first_name: "Adele" })).toBe("renamed");
    expect(label("update", ada, { ...ada, first_name: "Adele", last_name: "King" })).toBe("renamed");
  });

  test("a notes change reads as notes changed", () => {
    expect(label("update", ada, { ...ada, notes: "Likes maths" })).toBe("notes changed");
  });

  test("several kinds of change at once read as changed", () => {
    expect(label("update", ada, { ...ada, first_name: "Adele", is_active: false })).toBe("changed");
    expect(label("update", ada, { ...ada, notes: "Likes maths", outside_paused: true })).toBe("changed");
  });

  test("creating and deleting read as added / removed", () => {
    expect(label("insert", null, ada)).toBe("added");
    expect(label("delete", ada, null)).toBe("removed");
  });

  test("other tables keep the plain action", () => {
    expect(historyActionLabel(i18n, { table: "student_exceptions", action: "update", before: { note: "a" }, after: { note: "b" } })).toBe(
      "changed",
    );
  });

  test("a notes change is listed with before and after", () => {
    expect(historyChanges({ table: "students", action: "update", before: ada, after: { ...ada, notes: "Likes maths" } })).toEqual([
      "notes",
    ]);
    expect(historyValue(i18n, names, "notes", null)).toBe("—");
    expect(historyValue(i18n, names, "notes", "Likes maths")).toBe("Likes maths");
  });

  test("active and Outside paused read as words", () => {
    expect(historyValue(i18n, names, "is_active", false)).toBe("inactive");
    expect(historyValue(i18n, names, "is_active", true)).toBe("active");
    expect(historyValue(i18n, names, "outside_paused", true)).toBe("on");
  });
});

describe("historyChanges", () => {
  test("only an update lists changed fields; an added or removed entry lists none", () => {
    const ada = { student_id: 5, first_name: "Ada" };
    expect(historyChanges({ table: "students", action: "insert", before: null, after: ada })).toEqual([]);
    expect(historyChanges({ table: "students", action: "delete", before: ada, after: null })).toEqual([]);
  });
});

describe("historyTableLabel", () => {
  const kindOf = (id: number) => (id === 8 ? "club" : "group");
  const entry = (table: Table, data: RowData) => ({ table, action: "insert" as const, before: null, after: data });

  test("names the kind of thing that changed", () => {
    expect(historyTableLabel(i18n, entry("student_exceptions", { student_id: 1 }), kindOf)).toBe("one-off entry");
    expect(historyTableLabel(i18n, entry("app_settings", { holiday_mode: true }), kindOf)).toBe("settings");
    expect(historyTableLabel(i18n, entry("schedules_settings", { holiday_mode: true }), kindOf)).toBe("settings");
  });

  test("a plan entry of a Club reads as a club plan entry, by its Group's kind", () => {
    expect(historyTableLabel(i18n, entry("group_schedule_entries", { group_id: 3 }), kindOf)).toBe("group plan entry");
    expect(historyTableLabel(i18n, entry("group_schedule_entries", { group_id: 8 }), kindOf)).toBe("club plan entry");
  });

  test("a Club Membership reads as a club membership, by its own snapshot", () => {
    const removed = { table: "group_members" as const, action: "delete" as const, after: null };
    expect(historyTableLabel(i18n, { ...removed, before: { student_id: 1, group_id: 3, group_kind: "group" } }, kindOf)).toBe(
      "group membership",
    );
    expect(historyTableLabel(i18n, { ...removed, before: { student_id: 1, group_id: 3, group_kind: "club" } }, kindOf)).toBe(
      "club membership",
    );
  });
});

describe("membershipKind", () => {
  test("is read from the snapshot", () => {
    expect(membershipKind({ group_kind: "club" })).toBe("club");
  });

  test("a snapshot without a kind fails loudly", () => {
    expect(() => membershipKind({ student_id: 1, group_id: 3 })).toThrow(/kind/);
  });
});
