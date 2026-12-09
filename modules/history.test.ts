// History (lib/history.ts) as the Core's pages read it, through the Module registry: its Module
// and kind filters, and how an audit entry reads. Core kinds are described by the Core, the others
// by their Module's registry entry.
import { describe, expect, test } from "vitest";
import {
  groupHistoryLookups,
  historyActionLabel,
  membershipKind,
  type Action,
  type HistoryEntry,
  type HistoryNames,
  type RowData,
} from "@/lib/history";
import { history } from "@/modules/registry";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";
import tr from "@/locales/tr/messages.json";
import de from "@/locales/de/messages.json";

const i18n = createI18n(localeSettings("en"), en);
const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
const names: HistoryNames = {
  student: (id) => `Student ${id}`,
  group: (id) => `Group ${id}`,
  location: (id) => `Location ${id}`,
  rollCall: (id) => `Roll call ${id}`,
  rollCallTitle: (id) => `Title ${id}`,
  rollCallMark: (id) => `Mark ${id}`,
};
const inserted = (table: string, after: RowData): HistoryEntry => ({ table, action: "insert", before: null, after });

describe("summary", () => {
  test.each([
    ["student_travel_time", { student_id: 1, travel_minutes: 45 }, i18n, "45 minutes"],
    ["student_travel_time", { student_id: 1, travel_minutes: null }, i18n, "—"],
    [
      "student_schedule_entries",
      { student_id: 1, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", title: "Analysis" },
      i18n,
      "Monday 08:15–09:45 · Analysis",
    ],
    [
      "group_schedule_entries",
      { group_id: 3, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", location_id: 2, title: "Homework" },
      i18n,
      "Monday 08:15–09:45 · Location 2 · Homework",
    ],
    ["app_settings", { holiday_mode: true, active_season_id: 7 }, i18n, "Holiday mode: on · Active season: deleted #7"],
    ["app_settings", { holiday_mode: false, active_season_id: null }, i18n, "Holiday mode: off · Active season: none"],
    [
      "schedules_settings",
      { id: 1, holiday_mode: true, uni_plans_expected_from: null, updated_at: "2026-11-24T10:00:00Z" },
      i18n,
      "Holiday mode: on · Uni plans expected from: none",
    ],
    [
      "schedules_settings",
      { holiday_mode: false, uni_plans_expected_from: "2026-10-01" },
      dotted,
      "Holiday mode: off · Uni plans expected from: 01.10.2026",
    ],
    ["holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03", name: "Christmas" }, i18n, "Christmas, 2026-12-21 – 2027-01-03"],
    ["holiday_periods", { id: 2, first_day: "2026-12-08", last_day: "2026-12-08", name: null }, i18n, "2026-12-08"],
    ["group_members", { student_id: 4, group_id: 3, group_kind: "group" }, i18n, "Student 4 · Group: Group 3"],
    ["cycles", { id: 1, first_day: "2026-12-01", last_day: "2026-12-28" }, dotted, "01.12.2026 – 28.12.2026"],
    ["cycles", { id: 2, first_day: "2026-12-08", last_day: "2026-12-08" }, dotted, "08.12.2026"],
  ] as const)("%s %o reads as %s", (table, data, locale, expected) => {
    expect(history.summary(table, data, locale, names)).toBe(expected);
  });

  test("a Membership entry of a deleted Club still says Club, from its own snapshot", () => {
    const withDeleted: HistoryNames = { ...names, group: (id) => `Deleted #${id}` };
    expect(history.summary("group_members", { student_id: 4, group_id: 5, group_kind: "club" }, i18n, withDeleted)).toBe(
      "Student 4 · Club: Deleted #5",
    );
  });

  test("an unknown table fails loudly", () => {
    expect(() => history.summary("nope", {}, i18n, names)).toThrow(/nope/);
  });
});

describe("value", () => {
  test.each([
    ["schedules_settings", "holiday_mode", true, "on"],
    ["schedules_settings", "holiday_mode", false, "off"],
    // Legacy Season field: always a deleted fallback, without a Season lookup.
    ["group_schedule_entries", "season_id", 9, "deleted #9"],
    ["schedules_settings", "active_season_id", null, "none"],
    ["students", "is_active", false, "inactive"],
    ["students", "is_active", true, "active"],
    ["students", "outside_paused", true, "on"],
    ["cycles", "first_day", "2026-12-02", "02.12.2026"],
    ["cycles", "last_day", "2026-12-30", "30.12.2026"],
  ] as const)("%s.%s = %o reads as %s", (table, field, v, expected) => {
    expect(history.value(dotted, names, table, field, v)).toBe(expected);
  });
});

describe("kinds", () => {
  test("each kind lists its audited tables", () => {
    const kinds = ["students", "memberships", "announcements", "cycles", "group", "settings"];
    expect(Object.fromEntries(kinds.map((kind) => [kind, history.tables({ kind })]))).toEqual({
      students: ["students"],
      memberships: ["group_members"],
      announcements: ["announcements"],
      cycles: ["cycles"],
      group: ["group_schedule_entries", "group_plan_archives"],
      // Entries from before the move to schedules_settings stay under app_settings.
      settings: ["schedules_settings", "app_settings", "holiday_periods"],
    });
  });

  test("a Group or Club filter lists its Membership changes, Announcements, and plan entries", () => {
    expect(history.tables({ group: true })).toEqual([
      "group_members",
      "announcements",
      "group_schedule_entries",
      "group_plan_archives",
    ]);
  });

  test("every kind has a label", () => {
    expect(history.kinds({}).map((k) => i18n.t(history.kindLabel(k)))).toEqual([
      "Students",
      "Memberships",
      "Roll call takers",
      "Announcements",
      "Cycles",
      "One-off entries",
      "Uni plans",
      "Group and club plans",
      "Settings",
      "Roll calls",
      "Roll call lists",
      "Attendance settings",
      "Duty plans",
      "Duty types",
    ]);
  });
});

describe("Module filter", () => {
  const modules = ["core", "schedules", "attendance", "duties"];

  test("offers Core and then each registered Module", () => {
    expect(history.modules.map((m) => [m.id, i18n.t(m.label)])).toEqual([
      ["core", "Core"],
      ["schedules", "Schedules"],
      ["attendance", "Attendance"],
      ["duties", "Duties"],
    ]);
  });

  test("each Module lists its own kinds and tables", () => {
    expect(Object.fromEntries(modules.map((module) => [module, { kinds: history.kinds({ module }), tables: history.tables({ module }) }]))).toEqual({
      core: {
        kinds: ["students", "memberships", "rollCallTakers", "announcements", "cycles"],
        tables: ["students", "group_members", "roll_call_taker", "announcements", "cycles"],
      },
      schedules: {
        kinds: ["exceptions", "uni", "group", "settings"],
        tables: [
          "student_exceptions",
          "student_schedule_entries",
          "student_travel_time",
          "group_schedule_entries",
          "group_plan_archives",
          "schedules_settings",
          "app_settings",
          "holiday_periods",
        ],
      },
      attendance: {
        kinds: ["rollCalls", "rollCallLists", "attendanceSettings"],
        tables: ["roll_calls", "roll_call_students", "roll_call_titles", "roll_call_marks", "roll_call_mark_locations", "attendance_settings"],
      },
      duties: {
        kinds: ["dutyPlans", "dutyTypes"],
        tables: ["duty_plans", "duty_assignments", "duty_types", "duty_areas"],
      },
    });
  });

  test("a student filter offers each Module's kinds that can belong to a student", () => {
    expect(Object.fromEntries(modules.map((module) => [module, history.kinds({ module, student: true })]))).toEqual({
      core: ["students", "memberships", "rollCallTakers"],
      schedules: ["exceptions", "uni"],
      attendance: ["rollCalls"],
      duties: ["dutyPlans"],
    });
  });

  test("the kind filter narrows within the chosen Module, and a kind of another Module matches nothing", () => {
    expect(history.tables({ module: "schedules", kind: "uni" })).toEqual(["student_schedule_entries", "student_travel_time"]);
    expect(history.tables({ module: "core", kind: "uni" })).toEqual([]);
  });

  test("an unknown Module or kind lists nothing", () => {
    expect(history.kinds({ module: "nope" })).toEqual([]);
    expect(history.tables({ kind: "nope" })).toEqual([]);
  });
});

describe("moduleOf", () => {
  test("puts each audited table under its owner, and none under a table nobody audits", () => {
    const expected: Record<string, string | undefined> = {
      students: "core",
      group_members: "core",
      announcements: "core",
      groups: "core",
      cycles: "core",
      student_exceptions: "schedules",
      student_schedule_entries: "schedules",
      student_travel_time: "schedules",
      group_schedule_entries: "schedules",
      group_plan_archives: "schedules",
      // Settings logged before they moved to schedules_settings (#95) are all Schedules' settings.
      app_settings: "schedules",
      schedules_settings: "schedules",
      holiday_periods: "schedules",
      uni_plan_submissions: "schedules",
      uni_plan_submission_entries: "schedules",
      roll_calls: "attendance",
      roll_call_students: "attendance",
      roll_call_titles: "attendance",
      roll_call_marks: "attendance",
      duty_types: "duties",
      duty_plans: "duties",
      duty_assignments: "duties",
      nope: undefined,
    };
    expect(Object.fromEntries(Object.keys(expected).map((table) => [table, history.moduleOf(table)]))).toEqual(expected);
  });
});

describe("Roll call entries", () => {
  const started = { id: 5, title_id: 1, status: "open", scope_kind: "group", scope_label: "Study hall A", started_at: "2026-11-24T19:00:00Z", saved_at: null };
  const saved = { ...started, status: "saved", saved_at: "2026-11-24T19:20:00Z", counts: { "2": 12, "3": 1 }, unmarked: 2, total: 15 };
  const row = { id: 9, roll_call_id: 5, student_id: 4, mark_id: 3, note: "came back 21:40" };

  test("a started Roll call reads as its title, start time and status", () => {
    const summary = history.summary("roll_calls", started, i18n, names);
    expect(summary).toMatch(/^Title 1 · .+ · open$/);
  });

  test("a saved Roll call also reads as the counts per mark at save and the unmarked count", () => {
    expect(history.summary("roll_calls", saved, i18n, names)).toMatch(/ · saved · Mark 2: 12, Mark 3: 1, unmarked: 2$/);
  });

  test("a student row reads as its Roll call, student, mark and note, and belongs to the student", () => {
    expect(history.summary("roll_call_students", row, i18n, names)).toBe("Roll call 5 · Student 4 · Mark 3 · came back 21:40");
    expect(history.summary("roll_call_students", { ...row, mark_id: null, note: null }, i18n, names)).toBe("Roll call 5 · Student 4 · unmarked");
    expect(history.subject("roll_call_students", row)).toEqual({ type: "student", id: 4 });
    expect(history.subject("roll_calls", started)).toBeNull();
  });

  test("a changed mark reads by name, and cleared as unmarked", () => {
    expect(history.changes({ table: "roll_call_students", action: "update", before: row, after: { ...row, mark_id: null } })).toEqual(["mark_id"]);
    expect(history.value(i18n, names, "roll_call_students", "mark_id", 3)).toBe("Mark 3");
    expect(history.value(i18n, names, "roll_call_students", "mark_id", null)).toBe("unmarked");
  });

  test("saving changes the status", () => {
    expect(history.changes({ table: "roll_calls", action: "update", before: started, after: saved })).toEqual(["status", "saved_at"]);
  });
});

describe("Roll call list entries", () => {
  const present = { id: 2, key: "present", name: "Present", color: "#16a34a", position: 1, retired_at: null };

  test("read as the entry's name, marked when retired", () => {
    expect(history.summary("roll_call_titles", { id: 1, name: "Evening roll call", position: 1, retired_at: null }, i18n, names)).toBe(
      "Evening roll call",
    );
    expect(history.summary("roll_call_marks", { ...present, key: null, name: "Late", retired_at: "2026-11-24T10:00:00Z" }, i18n, names)).toBe(
      "Late · retired",
    );
  });

  test("list a rename, a recolour, a move and retiring, bookkeeping left out", () => {
    const after = { ...present, name: "Here", color: "#22c55e", position: 3, retired_at: null, updated_at: "b" };
    const entry = { table: "roll_call_marks", action: "update" as const, before: { ...present, updated_at: "a" }, after };
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel(entry.table, k)))).toEqual(["Name", "Colour", "Order"]);
    expect(history.value(i18n, names, "roll_call_titles", "retired_at", null)).toBe("no");
  });

  test("list a changed Mark weight, read as a percentage or Not counted", () => {
    const late = { ...present, key: null, name: "Late", weight: null };
    const entry = { table: "roll_call_marks", action: "update" as const, before: late, after: { ...late, weight: 75 } };
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel(entry.table, k)))).toEqual(["Weight"]);
    expect(history.value(i18n, names, "roll_call_marks", "weight", 75)).toBe("75%");
    expect(history.value(i18n, names, "roll_call_marks", "weight", 0)).toBe("0%");
    expect(history.value(i18n, names, "roll_call_marks", "weight", null)).toBe("not counted");
  });

  test("list changed Rate band levels as percentages, under Attendance settings", () => {
    const levels = { id: 1, yellow_from: 75, green_from: 90, updated_at: "2026-12-01T10:00:00Z" };
    const entry = { table: "attendance_settings", action: "update" as const, before: levels, after: { ...levels, yellow_from: 70 } };
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel(entry.table, k)))).toEqual(["Yellow from"]);
    expect(history.value(i18n, names, "attendance_settings", "green_from", 90)).toBe("90%");
    expect(history.summary("attendance_settings", levels, i18n, names)).toBe("Yellow from: 75% · Green from: 90%");
    expect(history.subject("attendance_settings", levels)).toBeNull();
  });
});

describe("Duty type entries", () => {
  const kitchen = { id: 1, name: "Kitchen cleanup", description: "Wipe counters", position: 1, retired_at: null };

  test("read as the Duty type's name, marked when retired", () => {
    expect(history.summary("duty_types", kitchen, i18n, names)).toBe("Kitchen cleanup");
    expect(history.summary("duty_types", { ...kitchen, retired_at: "2026-11-25T10:00:00Z" }, i18n, names)).toBe(
      "Kitchen cleanup · retired",
    );
  });

  test("list a rename, instructions edit, reorder and retiring, bookkeeping left out", () => {
    const before = { ...kitchen, updated_at: "a", updated_by: "u1" };
    const after = {
      ...kitchen,
      name: "Kitchen & sink",
      description: null,
      position: 2,
      retired_at: "2026-11-25T10:00:00Z",
      updated_at: "b",
      updated_by: "u2",
    };
    const entry = { table: "duty_types", action: "update" as const, before, after };
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel("duty_types", k)))).toEqual([
      "Name",
      "Instructions",
      "Order",
      "Retired",
    ]);
    expect(history.value(i18n, names, "duty_types", "description", null)).toBe("—");
    expect(history.value(i18n, names, "duty_types", "retired_at", null)).toBe("no");
  });
});

// Shared by the Duty plan tests and the translations below.
const published = {
  id: 12,
  title: "December 2026",
  status: "active",
  published_at: "2026-12-01T10:00:00Z",
  archived_plan_id: 11,
  covered_duty_type_count: 2,
  unassigned_duty_type_count: 1,
  assigned_student_count: 3,
};
const retiredRemoval = {
  duty_plan_id: 12,
  duty_plan_title: "December 2026",
  student_id: 4,
  duty_type_ids: [1],
  duty_names: ["Kitchen cleanup"],
  duty_type_id: 1,
  duty_type_name: "Kitchen cleanup",
  reason: "duty_type_retired",
};

describe("Duty plan and assignment entries", () => {
  const assignmentBefore = {
    duty_plan_id: 11,
    duty_plan_title: "November 2026",
    student_id: 4,
    duty_type_ids: [1, 2],
    duty_names: ["Kitchen cleanup", "Tea service"],
  };
  const assignmentAfter = {
    duty_plan_id: 12,
    duty_plan_title: "December 2026",
    student_id: 4,
    duty_type_ids: [1],
    duty_names: ["Kitchen cleanup"],
  };

  test("published Duty plan reads as title (or publish time) with coverage and student counts, belonging to no subject", () => {
    expect(history.summary("duty_plans", published, i18n, names)).toBe(
      "December 2026 · 2 duties covered · 1 unassigned · 3 students",
    );
    expect(
      history.summary("duty_plans", { ...published, unassigned_duty_type_count: 0 }, i18n, names),
    ).toBe("December 2026 · 2 duties covered · 3 students");
    expect(
      history.summary(
        "duty_plans",
        { ...published, title: null, covered_duty_type_count: 0, unassigned_duty_type_count: 2, assigned_student_count: 0 },
        dotted,
        names,
      ),
    ).toBe("01.12.2026 11:00 · No duties covered · 2 unassigned · No students");
    expect(history.subject("duty_plans", published)).toBeNull();
    expect(history.tableLabel(i18n, inserted("duty_plans", published), () => "group")).toBe("duty plan");
  });

  test("Duty assignment entry reads preserved Duty names, belongs to its Student, and diffs only duty_names", () => {
    expect(history.subject("duty_assignments", assignmentAfter)).toEqual({ type: "student", id: 4 });
    expect(history.tableLabel(i18n, inserted("duty_assignments", assignmentBefore), () => "group")).toBe("duty assignment");
    expect(history.summary("duty_assignments", assignmentBefore, i18n, names)).toBe(
      "Student 4 · Kitchen cleanup, Tea service · November 2026",
    );
    expect(
      history.summary("duty_assignments", { ...assignmentAfter, duty_plan_title: null }, i18n, names),
    ).toBe("Student 4 · Kitchen cleanup");
    // An untitled round reads as its publish time, as Duty plans are referred to by title and publish time.
    expect(
      history.summary(
        "duty_assignments",
        { ...assignmentAfter, duty_plan_title: null, duty_plan_published_at: "2026-12-01T10:00:00Z" },
        dotted,
        names,
      ),
    ).toBe("Student 4 · Kitchen cleanup · 01.12.2026 11:00");
    expect(history.summary("duty_assignments", retiredRemoval, i18n, names)).toBe(
      "Student 4 · Kitchen cleanup · December 2026 · duty type retired",
    );

    const updateEntry = {
      table: "duty_assignments",
      action: "update" as const,
      before: assignmentBefore,
      after: assignmentAfter,
    };
    expect(history.changes(updateEntry)).toEqual(["duty_names"]);
    expect(i18n.t(history.fieldLabel("duty_assignments", "duty_names"))).toBe("Duties");
    expect(history.value(i18n, names, "duty_assignments", "duty_names", assignmentBefore.duty_names)).toBe(
      "Kitchen cleanup, Tea service",
    );
    expect(history.value(i18n, names, "duty_assignments", "duty_names", [])).toBe("none");
    expect(history.value(i18n, names, "duty_assignments", "duty_names", null)).toBe("none");
  });
});

describe("subject", () => {
  test("each entry belongs to its student, Group or Club, both (a Membership), or nothing", () => {
    const cases: [string, RowData][] = [
      ["app_settings", { holiday_mode: true, active_season_id: null }],
      ["schedules_settings", { id: 1, holiday_mode: true, active_season_id: null }],
      ["holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03" }],
      ["group_schedule_entries", { group_id: 3 }],
      ["student_exceptions", { student_id: 4 }],
      ["group_members", { student_id: 4, group_id: 5, group_kind: "club" }],
      ["students", { student_id: 5, first_name: "Ada", last_name: "Lovelace" }],
      ["roll_call_titles", { id: 1, name: "Evening roll call" }],
      ["roll_call_marks", { id: 2, key: "present", name: "Present" }],
      ["duty_types", { id: 1, name: "Kitchen cleanup" }],
      ["announcements", { audience_type: "everyone", group_id: null }],
      ["announcements", { audience_type: "all_students", group_id: null }],
      ["announcements", { audience_type: "all_staff", group_id: null }],
      ["announcements", { audience_type: "group", group_id: 5, group_kind: "club" }],
      ["cycles", { id: 1, first_day: "2026-12-01", last_day: "2026-12-28" }],
    ];
    expect(cases.map(([table, data]) => [table, history.subject(table, data)])).toEqual([
      ["app_settings", null],
      ["schedules_settings", null],
      ["holiday_periods", null],
      ["group_schedule_entries", { type: "group", id: 3 }],
      ["student_exceptions", { type: "student", id: 4 }],
      ["group_members", { type: "membership", student: 4, group: 5, kind: "club" }],
      ["students", { type: "student", id: 5 }],
      ["roll_call_titles", null],
      ["roll_call_marks", null],
      ["duty_types", null],
      ["announcements", null],
      ["announcements", null],
      ["announcements", null],
      ["announcements", { type: "group", id: 5 }],
      ["cycles", null],
    ]);
  });
});

describe("Student record entries", () => {
  const ada = { student_id: 5, first_name: "Ada", last_name: "Lovelace", notes: null, is_active: true, outside_paused: false };

  test.each([
    [ada, "Ada Lovelace"],
    [{ ...ada, is_active: false, outside_paused: true }, "Ada Lovelace · inactive · uni plan paused"],
  ])("%o reads as %s, from the snapshot so a deleted student still has a name", (data, expected) => {
    expect(history.summary("students", data, i18n, names)).toBe(expected);
  });

  test.each<[string, string, Action, RowData | null, RowData | null, string]>([
    ["students", "Outside paused on", "update", ada, { ...ada, outside_paused: true }, "paused"],
    ["students", "Outside paused off", "update", { ...ada, outside_paused: true }, ada, "resumed"],
    ["students", "deactivating", "update", ada, { ...ada, is_active: false }, "deactivated"],
    ["students", "reactivating", "update", { ...ada, is_active: false }, ada, "reactivated"],
    ["students", "a first name change", "update", ada, { ...ada, first_name: "Adele" }, "renamed"],
    ["students", "a full name change", "update", ada, { ...ada, first_name: "Adele", last_name: "King" }, "renamed"],
    ["students", "a notes change", "update", ada, { ...ada, notes: "Likes maths" }, "notes changed"],
    ["students", "a rename and deactivation", "update", ada, { ...ada, first_name: "Adele", is_active: false }, "changed"],
    ["students", "a notes change and pause", "update", ada, { ...ada, notes: "Likes maths", outside_paused: true }, "changed"],
    ["students", "creating", "insert", null, ada, "added"],
    ["students", "deleting", "delete", ada, null, "removed"],
    ["student_exceptions", "any update", "update", { note: "a" }, { note: "b" }, "changed"],
  ])("%s: %s reads as %s", (table, _, action, before, after, expected) => {
    expect(historyActionLabel(i18n, { table, action, before, after })).toBe(expected);
  });

  test("a notes change is listed with before and after", () => {
    expect(history.changes({ table: "students", action: "update", before: ada, after: { ...ada, notes: "Likes maths" } })).toEqual([
      "notes",
    ]);
    expect(history.value(i18n, names, "students", "notes", null)).toBe("—");
    expect(history.value(i18n, names, "students", "notes", "Likes maths")).toBe("Likes maths");
  });
});

describe("changes", () => {
  test("only an update lists changed fields; an added or removed entry lists none", () => {
    const ada = { student_id: 5, first_name: "Ada" };
    expect(history.changes({ table: "students", action: "insert", before: null, after: ada })).toEqual([]);
    expect(history.changes({ table: "students", action: "delete", before: ada, after: null })).toEqual([]);
  });

  test("a Module's entry lists the Core's fields first, then its Module's, each labelled and read by its owner", () => {
    const before = { group_id: 3, season_id: 1, weekday: 1, start_time: "08:00:00", end_time: "09:00:00", location_id: 2, updated_at: "a" };
    const after = { ...before, group_id: 4, weekday: 2, location_id: 6, updated_at: "b" };
    const entry = { table: "group_schedule_entries", action: "update" as const, before, after };
    expect(history.changes(entry)).toEqual(["group_id", "weekday", "location_id"]);
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel(entry.table, k)))).toEqual(["Group", "Day", "Location"]);
    expect(history.changes(entry).map((k) => history.value(i18n, names, entry.table, k, after[k as keyof typeof after]))).toEqual([
      "Group 4",
      "Tuesday",
      "Location 6",
    ]);
  });

  test("a Module's own field order is preserved even when the Core defines a field with the same name", () => {
    const before = { student_id: 1, starts_at: "2026-11-24T10:00:00Z", ends_at: "2026-11-24T11:00:00Z", location_id: 2, title: "Old" };
    const after = { ...before, starts_at: "2026-11-24T12:00:00Z", title: "New" };
    expect(history.changes({ table: "student_exceptions", action: "update", before, after })).toEqual(["starts_at", "title"]);
  });

  test("an entry of a Core table lists only the Core's fields", () => {
    const ada = { student_id: 5, first_name: "Ada", weekday: 1 };
    expect(history.changes({ table: "students", action: "update", before: ada, after: { ...ada, first_name: "Adele", weekday: 2 } })).toEqual([
      "first_name",
    ]);
  });
});

describe("tableLabel", () => {
  test("names the kind of thing that changed, a plan entry by its Group's kind and a Membership by its own snapshot", () => {
    const kindOf = (id: number) => (id === 8 ? "club" : "group");
    const removedMembership = (group_kind: string): HistoryEntry => ({
      table: "group_members",
      action: "delete",
      before: { student_id: 1, group_id: 3, group_kind },
      after: null,
    });
    const entries: HistoryEntry[] = [
      inserted("student_exceptions", { student_id: 1 }),
      inserted("app_settings", { holiday_mode: true }),
      inserted("schedules_settings", { holiday_mode: true }),
      inserted("group_schedule_entries", { group_id: 3 }),
      inserted("group_schedule_entries", { group_id: 8 }),
      removedMembership("group"),
      removedMembership("club"),
      inserted("roll_call_titles", { id: 1, name: "Evening roll call" }),
      inserted("roll_call_marks", { id: 2, name: "Present" }),
      inserted("duty_types", { id: 1, name: "Kitchen cleanup" }),
      inserted("announcements", { title: "Quiet hours", audience_type: "everyone", group_id: null }),
    ];
    expect(entries.map((entry) => history.tableLabel(i18n, entry, kindOf))).toEqual([
      "one-off entry",
      "settings",
      "settings",
      "group plan entry",
      "club plan entry",
      "group membership",
      "club membership",
      "roll call title",
      "roll call mark",
      "duty type",
      "announcement",
    ]);
  });
});

// Shared by the Archived plan tests and the translations below.
const namedGroup = {
  id: 10,
  group_id: 3,
  group_kind: "group",
  group_name: "Study hall",
  name: "Winter",
  archived_at: "2026-12-01T10:00:00Z",
  entry_count: 3,
  event: "archived",
};
const unnamedClub = {
  id: 11,
  group_id: 8,
  group_kind: "club",
  group_name: "Football",
  name: null,
  archived_at: "2026-12-01T10:00:00Z",
  entry_count: 1,
  event: "archived",
};
// Even if live lookup falls back to "group" (deleted Club), snapshot group_kind preserves Club.
const fallbackGroup = () => "group" as const;

describe("Archived plan entries", () => {
  test("target their Group or Club", () => {
    expect(history.subject("group_plan_archives", namedGroup)).toEqual({ type: "group", id: 3 });
    expect(history.subject("group_plan_archives", unnamedClub)).toEqual({ type: "group", id: 8 });
  });

  test("render name or archive date fallback, entry count, action label, and Group vs Club labels", () => {
    const groupEntry = inserted("group_plan_archives", namedGroup);
    const clubEntry = inserted("group_plan_archives", unnamedClub);

    expect(history.summary("group_plan_archives", namedGroup, i18n, names)).toBe("Winter · 3 entries");
    expect(history.summary("group_plan_archives", unnamedClub, dotted, names)).toBe("01.12.2026 · 1 entry");
    expect(history.actionLabel(i18n, groupEntry)).toBe("archived");
    expect(history.tableLabel(i18n, groupEntry, fallbackGroup)).toBe("archived group plan");
    expect(history.tableLabel(i18n, clubEntry, fallbackGroup)).toBe("archived club plan");
  });

  test("a delete reads as removed whatever its last event, and an unknown event as the plain action", () => {
    const deleted: HistoryEntry = { table: "group_plan_archives", action: "delete", before: { ...unnamedClub, event: "renamed" }, after: null };
    const exploded: HistoryEntry = {
      table: "group_plan_archives",
      action: "update",
      before: { ...namedGroup, event: "renamed" },
      after: { ...namedGroup, name: "Spring", event: "exploded" },
    };
    expect(history.actionLabel(i18n, deleted)).toBe("removed");
    expect(history.actionLabel(i18n, exploded)).toBe("changed");
  });
});

describe("Announcement entries", () => {
  const everyone = {
    title: "Quiet hours",
    body: "Starts at 22:00.",
    audience_type: "everyone",
    group_id: null,
    show_until: null,
  };
  const datedStudents = {
    title: "Dinner moved",
    body: "Tonight at 19:00.",
    audience_type: "all_students",
    group_id: null,
    show_until: "2026-12-31",
  };
  const staffOnly = {
    title: "Shift handover",
    body: "Keys in cabinet B.",
    audience_type: "all_staff",
    group_id: null,
    show_until: null,
  };
  const clubPost = {
    title: "Soldering lab",
    body: "Bring kits.",
    audience_type: "group",
    group_id: 5,
    group_kind: "club",
    group_name: "Robotics",
    show_until: "2026-12-15",
  };

  test("read as title, audience (with Group/Club label when targeted), and optional Show until date", () => {
    expect(history.summary("announcements", everyone, i18n, names)).toBe("Quiet hours · Everyone");
    expect(history.summary("announcements", datedStudents, dotted, names)).toBe("Dinner moved · All students · Show until: 31.12.2026");
    expect(history.summary("announcements", staffOnly, i18n, names)).toBe("Shift handover · All staff");
    expect(history.summary("announcements", clubPost, dotted, names)).toBe("Soldering lab · Club: Group 5 · Show until: 15.12.2026");
  });

  test("list changed title, body and show_until fields, formatting audience_type, group_id and unset show_until cleanly", () => {
    const before = { ...datedStudents, updated_at: "a", updated_by: "u1" };
    const after = { ...datedStudents, title: "Dinner at 19:30", body: "Updated time.", show_until: null, updated_at: "b", updated_by: "u2" };
    const entry = { table: "announcements", action: "update" as const, before, after };

    expect(history.changes(entry)).toEqual(["title", "body", "show_until"]);
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel("announcements", k)))).toEqual(["Title", "Message", "Show until"]);
    expect(history.value(dotted, names, "announcements", "show_until", "2026-12-31")).toBe("31.12.2026");
    expect(history.value(dotted, names, "announcements", "show_until", null)).toBe("none");
    expect(history.value(i18n, names, "announcements", "audience_type", "everyone")).toBe("Everyone");
    expect(history.value(i18n, names, "announcements", "audience_type", "all_students")).toBe("All students");
    expect(history.value(i18n, names, "announcements", "audience_type", "all_staff")).toBe("All staff");
    expect(history.value(i18n, names, "announcements", "audience_type", "group")).toBe("One group or club");
    expect(history.value(i18n, names, "announcements", "group_id", 5)).toBe("Group 5");
    expect(history.value(i18n, names, "announcements", "group_id", null)).toBe("—");
  });

  test("deleted Group/Club lookups fall back from live row to groups delete snapshot, then Announcement snapshot, then deleted label", () => {
    const live = new Map([[1, { name: "Live Group", kind: "group" as const }]]);
    const deletedGroups = new Map<number, RowData>([[2, { name: "Renamed Club", kind: "club" }]]);
    const entries = [
      { table: "announcements", action: "delete" as const, before: { ...clubPost, group_id: 2, group_name: "Old Club", group_kind: "club" }, after: null },
      { table: "announcements", action: "delete" as const, before: { ...clubPost, group_id: 3, group_name: "Snapshot Club", group_kind: "club" }, after: null },
      { table: "group_members", action: "delete" as const, before: { student_id: 1, group_id: 4, group_kind: "club" }, after: null },
    ];

    const { groupKind, groupName } = groupHistoryLookups(live, deletedGroups, entries, i18n);

    expect(groupKind(1)).toBe("group");
    expect(groupName(1)).toBe("Live Group");

    // Deleted Club with a `groups` delete row keeps its final name and club kind.
    expect(groupKind(2)).toBe("club");
    expect(groupName(2)).toBe("Renamed Club");

    // Deleted Club with only an Announcement snapshot keeps the snapshot's name and club kind.
    expect(groupKind(3)).toBe("club");
    expect(groupName(3)).toBe("Snapshot Club");
    const withLookup: HistoryNames = { ...names, group: groupName };
    expect(history.summary("announcements", { ...clubPost, group_id: 3, show_until: null }, i18n, withLookup)).toBe(
      "Soldering lab · Club: Snapshot Club",
    );

    // Deleted Club without any name falls back to the localized deleted club label.
    expect(groupKind(4)).toBe("club");
    expect(groupName(4)).toBe("Deleted club #4");

    // Unknown deleted id falls back to deleted group label.
    expect(groupKind(99)).toBe("group");
    expect(groupName(99)).toBe("Deleted group #99");
  });
});

describe("groupHistoryLookups across tables", () => {
  const none = new Map<number, { name: string; kind: "group" | "club" }>();
  const noDeleted = new Map<number, RowData>();

  test("Membership and Announcement snapshots label deleted Groups/Clubs as before, now alongside Archived plan snapshots", () => {
    const entries = [
      // Membership: kind only (no name), as before.
      { table: "group_members", action: "delete" as const, before: { student_id: 1, group_id: 4, group_kind: "club" }, after: null },
      // Announcement: kind and name, as before.
      { table: "announcements", action: "delete" as const, before: { group_id: 5, group_kind: "club", group_name: "Chess" }, after: null },
      // Archived plan: kind and name, newly read.
      { table: "group_plan_archives", action: "insert" as const, before: null, after: { group_id: 6, group_kind: "club", group_name: "Football", event: "archived" } },
      // Group plan entries carry neither: they leave the fallback alone.
      { table: "group_schedule_entries", action: "delete" as const, before: { group_id: 7, weekday: 1 }, after: null },
    ];
    const { groupKind, groupName } = groupHistoryLookups(none, noDeleted, entries, i18n);

    expect([groupKind(4), groupName(4)]).toEqual(["club", "Deleted club #4"]);
    expect([groupKind(5), groupName(5)]).toEqual(["club", "Chess"]);
    expect([groupKind(6), groupName(6)]).toEqual(["club", "Football"]);
    expect([groupKind(7), groupName(7)]).toEqual(["group", "Deleted group #7"]);
  });

  test("an Archived plan or plan-entry snapshot never overrides the Membership kind or Announcement name read first", () => {
    const entries = [
      { table: "group_members", action: "delete" as const, before: { student_id: 1, group_id: 4, group_kind: "club" }, after: null },
      { table: "announcements", action: "delete" as const, before: { group_id: 5, group_kind: "club", group_name: "Chess" }, after: null },
      { table: "group_plan_archives", action: "insert" as const, before: null, after: { group_id: 4, group_kind: "group", group_name: "Other" } },
      { table: "group_plan_archives", action: "insert" as const, before: null, after: { group_id: 5, group_kind: "group", group_name: "Other" } },
      { table: "group_schedule_entries", action: "delete" as const, before: { group_id: 5, weekday: 1 }, after: null },
    ];
    const { groupKind, groupName } = groupHistoryLookups(none, noDeleted, entries, i18n);

    expect(groupKind(4)).toBe("club");
    expect([groupKind(5), groupName(5)]).toEqual(["club", "Chess"]);
  });
});

describe("membershipKind", () => {
  test("a snapshot without a kind fails loudly", () => {
    expect(() => membershipKind({ student_id: 1, group_id: 3 })).toThrow(/kind/);
  });
});

describe("translations", () => {
  const archived = inserted("group_plan_archives", namedGroup);
  const archivedClub = inserted("group_plan_archives", unnamedClub);
  const activated: HistoryEntry = { table: "group_plan_archives", action: "update", before: null, after: { ...namedGroup, event: "activated", outgoing_archive_id: 99 } };
  const renamed: HistoryEntry = {
    table: "group_plan_archives",
    action: "update",
    before: { ...namedGroup, event: "renamed" },
    after: { ...namedGroup, name: "Spring", event: "renamed" },
  };
  const deletedArchive: HistoryEntry = { table: "group_plan_archives", action: "delete", before: { ...unnamedClub, event: undefined }, after: null };
  const removedAssignment: HistoryEntry = { table: "duty_assignments", action: "delete", before: retiredRemoval, after: null };

  test.each([
    [
      "de",
      createI18n(localeSettings("de"), de),
      {
        dutyPlansKind: "Dienstpläne",
        dutyPlanLabel: "Dienstplan",
        dutyAssignmentLabel: "Dienstzuteilung",
        dutyPlanSummary: "December 2026 · 2 Dienste besetzt · 1 unbesetzt · 3 Studenten",
        retiredRemovalSummary: "Student 4 · Kitchen cleanup · December 2026 · Dienstart ausgemustert",
        archiveSummary: "Winter · 3 Einträge",
        archiveDateSummary: "2026-12-01 · 1 Eintrag",
        archivedAction: "archiviert",
        activatedAction: "aktiviert",
        renamedAction: "umbenannt",
        removedAction: "entfernt",
        archiveGroupLabel: "archivierter Gruppenplan",
        archiveClubLabel: "archivierter Clubplan",
        noArchiveName: "keiner",
        cycleLabel: "Zyklus",
      },
    ],
    [
      "tr",
      createI18n(localeSettings("tr"), tr),
      {
        dutyPlansKind: "Temizlik planları",
        dutyPlanLabel: "Temizlik planı",
        dutyAssignmentLabel: "Temizlik ataması",
        dutyPlanSummary: "December 2026 · 2 temizlik dolu · 1 atanmamış · 3 talebe",
        retiredRemovalSummary: "Student 4 · Kitchen cleanup · December 2026 · Temizlik türü emekliye ayrıldı",
        archiveSummary: "Winter · 3 kayıt",
        archiveDateSummary: "2026-12-01 · 1 kayıt",
        archivedAction: "arşivlendi",
        activatedAction: "aktif yapıldı",
        renamedAction: "yeniden adlandırıldı",
        removedAction: "kaldırdı",
        archiveGroupLabel: "arşivlenmiş grup planı",
        archiveClubLabel: "arşivlenmiş kulüp planı",
        noArchiveName: "yok",
        cycleLabel: "döngü",
      },
    ],
  ])("History reads cleanly in %s", (_, t, expected) => {
    expect({
      dutyPlansKind: t.t(history.kindLabel("dutyPlans")),
      dutyPlanLabel: history.tableLabel(t, inserted("duty_plans", published), fallbackGroup),
      dutyAssignmentLabel: history.tableLabel(t, removedAssignment, fallbackGroup),
      dutyPlanSummary: history.summary("duty_plans", published, t, names),
      retiredRemovalSummary: history.summary("duty_assignments", retiredRemoval, t, names),
      archiveSummary: history.summary("group_plan_archives", namedGroup, t, names),
      archiveDateSummary: history.summary("group_plan_archives", unnamedClub, t, names),
      archivedAction: history.actionLabel(t, archived),
      activatedAction: history.actionLabel(t, activated),
      renamedAction: history.actionLabel(t, renamed),
      removedAction: history.actionLabel(t, deletedArchive),
      archiveGroupLabel: history.tableLabel(t, archived, fallbackGroup),
      archiveClubLabel: history.tableLabel(t, archivedClub, fallbackGroup),
      noArchiveName: history.value(t, names, "group_plan_archives", "name", null),
      cycleLabel: history.tableLabel(t, inserted("cycles", { id: 1, first_day: "2026-12-01", last_day: "2026-12-28" }), fallbackGroup),
    }).toEqual(expected);
  });
});
