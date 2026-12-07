// History (lib/history.ts) as the Core's pages read it, through the Module registry: its Module
// and kind filters, and how an audit entry reads. Core kinds are described by the Core, the others
// by their Module's registry entry.
import { describe, expect, test } from "vitest";
import {
  groupHistoryLookups,
  historyActionLabel,
  membershipKind,
  type Action,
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
const names: HistoryNames = {
  student: (id) => `Student ${id}`,
  group: (id) => `Group ${id}`,
  location: (id) => `Location ${id}`,
  rollCall: (id) => `Roll call ${id}`,
  rollCallTitle: (id) => `Title ${id}`,
  rollCallMark: (id) => `Mark ${id}`,
};

describe("summary", () => {
  test("a Travel time entry, which has no weekday or times, reads as its duration", () => {
    expect(history.summary("student_travel_time", { student_id: 1, travel_minutes: 45 }, i18n, names)).toBe("45 minutes");
  });

  test("a cleared Travel time reads as a dash", () => {
    expect(history.summary("student_travel_time", { student_id: 1, travel_minutes: null }, i18n, names)).toBe("—");
  });

  test("a Uni plan entry reads as its weekday, times and title", () => {
    expect(
      history.summary(
        "student_schedule_entries",
        { student_id: 1, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", title: "Analysis" },
        i18n,
        names,
      ),
    ).toBe("Monday 08:15–09:45 · Analysis");
  });

  test("a Group plan entry reads as its weekday, times, location and title without a Season", () => {
    expect(
      history.summary(
        "group_schedule_entries",
        { group_id: 3, weekday: 1, start_time: "08:15:00", end_time: "09:45:00", location_id: 2, title: "Homework" },
        i18n,
        names,
      ),
    ).toBe("Monday 08:15–09:45 · Location 2 · Homework");
  });

  test("a legacy settings entry with an Active season degrades gracefully without a Season lookup", () => {
    expect(history.summary("app_settings", { holiday_mode: true, active_season_id: 7 }, i18n, names)).toBe(
      "Holiday mode: on · Active season: deleted #7",
    );
  });

  test("a legacy settings entry without an Active season says none", () => {
    expect(history.summary("app_settings", { holiday_mode: false, active_season_id: null }, i18n, names)).toBe(
      "Holiday mode: off · Active season: none",
    );
  });

  test("a schedules_settings entry reads Holiday mode and Uni plans expected from, omitting removed Active season", () => {
    expect(
      history.summary(
        "schedules_settings",
        { id: 1, holiday_mode: true, uni_plans_expected_from: null, updated_at: "2026-11-24T10:00:00Z" },
        i18n,
        names,
      ),
    ).toBe("Holiday mode: on · Uni plans expected from: none");
  });

  test("a legacy schedules_settings entry carrying active_season_id still degrades gracefully", () => {
    expect(
      history.summary(
        "schedules_settings",
        { id: 1, holiday_mode: true, active_season_id: 7, uni_plans_expected_from: null, updated_at: "2026-11-24T10:00:00Z" },
        i18n,
        names,
      ),
    ).toBe("Holiday mode: on · Active season: deleted #7 · Uni plans expected from: none");
  });

  test("a Holiday period reads as its name and days, or just its days", () => {
    expect(
      history.summary("holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03", name: "Christmas" }, i18n, names),
    ).toBe("Christmas, 2026-12-21 – 2027-01-03");
    expect(history.summary("holiday_periods", { id: 2, first_day: "2026-12-08", last_day: "2026-12-08", name: null }, i18n, names)).toBe(
      "2026-12-08",
    );
  });

  test("a settings entry with Uni plans expected from reads it as a date, or none", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    expect(
      history.summary(
        "schedules_settings",
        { holiday_mode: false, uni_plans_expected_from: "2026-10-01" },
        dotted,
        names,
      ),
    ).toBe("Holiday mode: off · Uni plans expected from: 01.10.2026");
    expect(
      history.summary("schedules_settings", { holiday_mode: false, uni_plans_expected_from: null }, i18n, names),
    ).toBe("Holiday mode: off · Uni plans expected from: none");
  });

  test("a Membership entry names the student and the Group it is about", () => {
    expect(history.summary("group_members", { student_id: 4, group_id: 3, group_kind: "group" }, i18n, names)).toBe(
      "Student 4 · Group: Group 3",
    );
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
  test("Holiday mode reads as on or off", () => {
    expect(history.value(i18n, names, "schedules_settings", "holiday_mode", true)).toBe("on");
    expect(history.value(i18n, names, "schedules_settings", "holiday_mode", false)).toBe("off");
  });

  test("legacy Season fields degrade gracefully to deleted fallback without a Season lookup", () => {
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", 7)).toBe("deleted #7");
    expect(history.value(i18n, names, "group_schedule_entries", "season_id", 9)).toBe("deleted #9");
  });

  test("no Active season reads as none, not a blank", () => {
    expect(history.value(i18n, names, "schedules_settings", "active_season_id", null)).toBe("none");
  });
});

describe("kinds", () => {
  test("settings and Holiday period entries share the settings kind", () => {
    // Entries from before the move to schedules_settings stay under app_settings.
    expect(history.tables({ kind: "settings" })).toEqual(["schedules_settings", "app_settings", "holiday_periods"]);
  });

  test("Membership entries have their own kind, which a student filter offers", () => {
    expect(history.tables({ kind: "memberships" })).toEqual(["group_members"]);
    expect(history.tables({})).toContain("group_members");
    expect(history.kinds({ student: true })).toContain("memberships");
  });

  test("a Group or Club filter lists its Membership changes, Announcements, and plan entries", () => {
    expect(history.tables({ group: true })).toEqual([
      "group_members",
      "announcements",
      "group_schedule_entries",
      "group_plan_archives",
    ]);
  });

  test("a student filter doesn't offer settings or announcements", () => {
    expect(history.kinds({ student: true })).not.toContain("settings");
    expect(history.kinds({ student: true })).not.toContain("announcements");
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
  test("offers Core and then each registered Module", () => {
    expect(history.modules.map((m) => [m.id, i18n.t(m.label)])).toEqual([
      ["core", "Core"],
      ["schedules", "Schedules"],
      ["attendance", "Attendance"],
      ["duties", "Duties"],
    ]);
  });

  test("Core lists Students, Memberships, Roll call takers, Announcements and Cycles", () => {
    expect(history.kinds({ module: "core" })).toEqual(["students", "memberships", "rollCallTakers", "announcements", "cycles"]);
    expect(history.tables({ module: "core" })).toEqual(["students", "group_members", "roll_call_taker", "announcements", "cycles"]);
  });

  test("Schedules lists plans, Exceptions, Travel time, settings and Holiday periods", () => {
    expect(history.kinds({ module: "schedules" })).toEqual(["exceptions", "uni", "group", "settings"]);
    expect(history.tables({ module: "schedules" })).toEqual([
      "student_exceptions",
      "student_schedule_entries",
      "student_travel_time",
      "group_schedule_entries",
      "group_plan_archives",
      "schedules_settings",
      "app_settings",
      "holiday_periods",
    ]);
  });

  test("Attendance lists its Roll calls, its Roll call lists and its settings", () => {
    expect(history.kinds({ module: "attendance" })).toEqual(["rollCalls", "rollCallLists", "attendanceSettings"]);
    expect(history.tables({ module: "attendance" })).toEqual([
      "roll_calls",
      "roll_call_students",
      "roll_call_titles",
      "roll_call_marks",
      "roll_call_mark_locations",
      "attendance_settings",
    ]);
  });

  test("Attendance's Roll calls can belong to a student, its lists to no one, and nothing to a Group or Club", () => {
    expect(history.kinds({ module: "attendance", student: true })).toEqual(["rollCalls"]);
    expect(history.tables({ module: "attendance", group: true })).toEqual([]);
  });

  test("Duties lists its Duty plans, Duty types, and Duty areas; Duty plans can belong to a student and nothing belongs to a Group or Club", () => {
    expect(history.kinds({ module: "duties" })).toEqual(["dutyPlans", "dutyTypes"]);
    expect(history.tables({ module: "duties" })).toEqual(["duty_plans", "duty_assignments", "duty_types", "duty_areas"]);
    expect(history.kinds({ module: "duties", student: true })).toEqual(["dutyPlans"]);
    expect(history.tables({ module: "duties", group: true })).toEqual([]);
  });

  test("All lists every Module's kinds", () => {
    expect(history.kinds({})).toEqual([
      ...history.kinds({ module: "core" }),
      ...history.kinds({ module: "schedules" }),
      ...history.kinds({ module: "attendance" }),
      ...history.kinds({ module: "duties" }),
    ]);
  });

  test("the kind filter narrows within the chosen Module, and a kind of another Module matches nothing", () => {
    expect(history.tables({ module: "schedules", kind: "uni" })).toEqual(["student_schedule_entries", "student_travel_time"]);
    expect(history.tables({ module: "core", kind: "uni" })).toEqual([]);
  });

  test("a student filter offers each Module's kinds that can belong to a student", () => {
    expect(history.kinds({ module: "core", student: true })).toEqual(["students", "memberships", "rollCallTakers"]);
    expect(history.kinds({ module: "schedules", student: true })).toEqual(["exceptions", "uni"]);
  });

  test("a Group or Club filter lists its Memberships and Announcements under Core and its plan entries under Schedules", () => {
    expect(history.tables({ module: "core", group: true })).toEqual(["group_members", "announcements"]);
    expect(history.tables({ module: "schedules", group: true })).toEqual(["group_schedule_entries", "group_plan_archives"]);
  });

  test("an unknown Module or kind lists nothing", () => {
    expect(history.kinds({ module: "nope" })).toEqual([]);
    expect(history.tables({ kind: "nope" })).toEqual([]);
  });
});

describe("moduleOf", () => {
  test("puts Students, Memberships, Announcements and Groups under Core", () => {
    for (const table of ["students", "group_members", "announcements", "groups"]) expect(history.moduleOf(table), table).toBe("core");
  });

  test("puts plans, Exceptions, Travel time, settings, Holiday periods and Uni plan submissions under Schedules", () => {
    for (const table of [
      "student_exceptions",
      "student_schedule_entries",
      "student_travel_time",
      "group_schedule_entries",
      "group_plan_archives",
      // Settings logged before they moved to schedules_settings (#95) are all Schedules' settings.
      "app_settings",
      "schedules_settings",
      "holiday_periods",
      "uni_plan_submissions",
      "uni_plan_submission_entries",
    ])
      expect(history.moduleOf(table), table).toBe("schedules");
  });

  test("knows no Module for a table nobody audits", () => {
    expect(history.moduleOf("nope")).toBeUndefined();
  });
});

describe("Roll call entries", () => {
  const started = { id: 5, title_id: 1, status: "open", scope_kind: "group", scope_label: "Study hall A", started_at: "2026-11-24T19:00:00Z", saved_at: null };
  const saved = { ...started, status: "saved", saved_at: "2026-11-24T19:20:00Z", counts: { "2": 12, "3": 1 }, unmarked: 2, total: 15 };
  const row = { id: 9, roll_call_id: 5, student_id: 4, mark_id: 3, note: "came back 21:40" };

  test("belong to Attendance", () => {
    expect(history.moduleOf("roll_calls")).toBe("attendance");
    expect(history.moduleOf("roll_call_students")).toBe("attendance");
  });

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
  const evening = { id: 1, name: "Evening roll call", position: 1, retired_at: null };
  const present = { id: 2, key: "present", name: "Present", color: "#16a34a", position: 1, retired_at: null };

  test("belong to Attendance", () => {
    expect(history.moduleOf("roll_call_titles")).toBe("attendance");
    expect(history.moduleOf("roll_call_marks")).toBe("attendance");
  });

  test("read as the entry's name, marked when retired", () => {
    expect(history.summary("roll_call_titles", evening, i18n, names)).toBe("Evening roll call");
    expect(history.summary("roll_call_marks", { ...present, key: null, name: "Late", retired_at: "2026-11-24T10:00:00Z" }, i18n, names)).toBe(
      "Late · retired",
    );
  });

  test("name what changed: a roll call title or mark", () => {
    const entry = (table: string, data: RowData) => ({ table, action: "insert" as const, before: null, after: data });
    expect(history.tableLabel(i18n, entry("roll_call_titles", evening), () => "group")).toBe("roll call title");
    expect(history.tableLabel(i18n, entry("roll_call_marks", present), () => "group")).toBe("roll call mark");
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

  test("belong to no student, Group or Club", () => {
    expect(history.subject("roll_call_titles", evening)).toBeNull();
    expect(history.subject("roll_call_marks", present)).toBeNull();
  });
});

describe("Duty type entries", () => {
  const kitchen = { id: 1, name: "Kitchen cleanup", description: "Wipe counters", position: 1, retired_at: null };

  test("belong to Duties", () => {
    expect(history.moduleOf("duty_types")).toBe("duties");
  });

  test("read as the Duty type's name, marked when retired", () => {
    expect(history.summary("duty_types", kitchen, i18n, names)).toBe("Kitchen cleanup");
    expect(history.summary("duty_types", { ...kitchen, retired_at: "2026-11-25T10:00:00Z" }, i18n, names)).toBe(
      "Kitchen cleanup · retired",
    );
  });

  test("name what changed as duty type", () => {
    const entry = { table: "duty_types", action: "insert" as const, before: null, after: kitchen };
    expect(history.tableLabel(i18n, entry, () => "group")).toBe("duty type");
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

  test("belong to no student, Group or Club", () => {
    expect(history.subject("duty_types", kitchen)).toBeNull();
  });
});

describe("Duty plan and assignment entries", () => {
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

  test("belong to Duties", () => {
    expect(history.moduleOf("duty_plans")).toBe("duties");
    expect(history.moduleOf("duty_assignments")).toBe("duties");
  });

  test("published Duty plan reads as title (or publish time) with coverage and student counts, belonging to no subject", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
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
    expect(
      history.tableLabel(i18n, { table: "duty_plans", action: "insert", before: null, after: published }, () => "group"),
    ).toBe("duty plan");
  });

  test("Duty assignment entry reads preserved Duty names, belongs to its Student, and diffs only duty_names", () => {
    expect(history.subject("duty_assignments", assignmentAfter)).toEqual({ type: "student", id: 4 });
    expect(
      history.tableLabel(
        i18n,
        { table: "duty_assignments", action: "insert", before: null, after: assignmentBefore },
        () => "group",
      ),
    ).toBe("duty assignment");
    expect(history.summary("duty_assignments", assignmentBefore, i18n, names)).toBe(
      "Student 4 · Kitchen cleanup, Tea service · November 2026",
    );
    expect(
      history.summary("duty_assignments", { ...assignmentAfter, duty_plan_title: null }, i18n, names),
    ).toBe("Student 4 · Kitchen cleanup");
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

  test("Duties History labels and summaries render cleanly in Turkish and German", () => {
    const trI18n = createI18n(localeSettings("tr"), tr);
    const deI18n = createI18n(localeSettings("de"), de);

    expect(trI18n.t(history.kindLabel("dutyPlans"))).toBe("Temizlik planları");
    expect(deI18n.t(history.kindLabel("dutyPlans"))).toBe("Dienstpläne");

    expect(
      history.tableLabel(trI18n, { table: "duty_plans", action: "insert", before: null, after: published }, () => "group"),
    ).toBe("Temizlik planı");
    expect(
      history.tableLabel(trI18n, { table: "duty_assignments", action: "delete", before: retiredRemoval, after: null }, () => "group"),
    ).toBe("Temizlik ataması");
    expect(history.summary("duty_plans", published, trI18n, names)).toBe(
      "December 2026 · 2 temizlik dolu · 1 atanmamış · 3 talebe",
    );
    expect(history.summary("duty_assignments", retiredRemoval, trI18n, names)).toBe(
      "Student 4 · Kitchen cleanup · December 2026 · Temizlik türü emekliye ayrıldı",
    );

    expect(
      history.tableLabel(deI18n, { table: "duty_plans", action: "insert", before: null, after: published }, () => "group"),
    ).toBe("Dienstplan");
    expect(
      history.tableLabel(deI18n, { table: "duty_assignments", action: "delete", before: retiredRemoval, after: null }, () => "group"),
    ).toBe("Dienstzuteilung");
    expect(history.summary("duty_plans", published, deI18n, names)).toBe(
      "December 2026 · 2 Dienste besetzt · 1 unbesetzt · 3 Studenten",
    );
    expect(history.summary("duty_assignments", retiredRemoval, deI18n, names)).toBe(
      "Student 4 · Kitchen cleanup · December 2026 · Dienstart ausgemustert",
    );
  });
});

describe("subject", () => {
  test("settings entries belong to no student, Group or Club", () => {
    expect(history.subject("app_settings", { holiday_mode: true, active_season_id: null })).toBeNull();
    expect(history.subject("schedules_settings", { id: 1, holiday_mode: true, active_season_id: null })).toBeNull();
    expect(history.subject("holiday_periods", { id: 1, first_day: "2026-12-21", last_day: "2027-01-03" })).toBeNull();
  });

  test("plan and student entries name what they belong to", () => {
    expect(history.subject("group_schedule_entries", { group_id: 3 })).toEqual({ type: "group", id: 3 });
    expect(history.subject("student_exceptions", { student_id: 4 })).toEqual({ type: "student", id: 4 });
  });

  test("a Membership entry belongs to both its student and its Group or Club, kind included", () => {
    expect(history.subject("group_members", { student_id: 4, group_id: 5, group_kind: "club" })).toEqual({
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
    expect(history.tables({ kind: "students" })).toEqual(["students"]);
    expect(history.kinds({ student: true })).toContain("students");
  });

  test("belong to their student", () => {
    expect(history.subject("students", ada)).toEqual({ type: "student", id: 5 });
  });

  test("read as the student's name from the snapshot, so a deleted student still has one", () => {
    expect(history.summary("students", ada, i18n, names)).toBe("Ada Lovelace");
  });

  test("mark an inactive or paused student", () => {
    expect(history.summary("students", { ...ada, is_active: false, outside_paused: true }, i18n, names)).toBe(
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
    expect(history.changes({ table: "students", action: "update", before: ada, after: { ...ada, notes: "Likes maths" } })).toEqual([
      "notes",
    ]);
    expect(history.value(i18n, names, "students", "notes", null)).toBe("—");
    expect(history.value(i18n, names, "students", "notes", "Likes maths")).toBe("Likes maths");
  });

  test("active and Outside paused read as words", () => {
    expect(history.value(i18n, names, "students", "is_active", false)).toBe("inactive");
    expect(history.value(i18n, names, "students", "is_active", true)).toBe("active");
    expect(history.value(i18n, names, "students", "outside_paused", true)).toBe("on");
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
  const kindOf = (id: number) => (id === 8 ? "club" : "group");
  const entry = (table: string, data: RowData) => ({ table, action: "insert" as const, before: null, after: data });

  test("names the kind of thing that changed", () => {
    expect(history.tableLabel(i18n, entry("student_exceptions", { student_id: 1 }), kindOf)).toBe("one-off entry");
    expect(history.tableLabel(i18n, entry("app_settings", { holiday_mode: true }), kindOf)).toBe("settings");
    expect(history.tableLabel(i18n, entry("schedules_settings", { holiday_mode: true }), kindOf)).toBe("settings");
  });

  test("a plan entry of a Club reads as a club plan entry, by its Group's kind", () => {
    expect(history.tableLabel(i18n, entry("group_schedule_entries", { group_id: 3 }), kindOf)).toBe("group plan entry");
    expect(history.tableLabel(i18n, entry("group_schedule_entries", { group_id: 8 }), kindOf)).toBe("club plan entry");
  });

  test("a Club Membership reads as a club membership, by its own snapshot", () => {
    const removed = { table: "group_members" as const, action: "delete" as const, after: null };
    expect(history.tableLabel(i18n, { ...removed, before: { student_id: 1, group_id: 3, group_kind: "group" } }, kindOf)).toBe(
      "group membership",
    );
    expect(history.tableLabel(i18n, { ...removed, before: { student_id: 1, group_id: 3, group_kind: "club" } }, kindOf)).toBe(
      "club membership",
    );
  });
});

describe("Archived plan entries", () => {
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

  test("belong to Schedules under the Group/Club plans kind and target their Group or Club", () => {
    expect(history.moduleOf("group_plan_archives")).toBe("schedules");
    expect(history.tables({ kind: "group" })).toEqual(["group_schedule_entries", "group_plan_archives"]);
    expect(history.subject("group_plan_archives", namedGroup)).toEqual({ type: "group", id: 3 });
    expect(history.subject("group_plan_archives", unnamedClub)).toEqual({ type: "group", id: 8 });
  });

  test("render name or archive date fallback, entry count, action label, and Group vs Club labels in en, de, tr", () => {
    const dottedEn = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    const deI18n = createI18n(localeSettings("de"), de);
    const trI18n = createI18n(localeSettings("tr"), tr);
    const groupEntry = { table: "group_plan_archives", action: "insert" as const, before: null, after: namedGroup };
    const clubEntry = { table: "group_plan_archives", action: "insert" as const, before: null, after: unnamedClub };
    // Even if live lookup falls back to "group" (deleted Club), snapshot group_kind preserves Club.
    const fallbackGroup = () => "group" as const;

    expect(history.summary("group_plan_archives", namedGroup, i18n, names)).toBe("Winter · 3 entries");
    expect(history.summary("group_plan_archives", unnamedClub, dottedEn, names)).toBe("01.12.2026 · 1 entry");
    expect(history.actionLabel(i18n, groupEntry)).toBe("archived");
    expect(history.tableLabel(i18n, groupEntry, fallbackGroup)).toBe("archived group plan");
    expect(history.tableLabel(i18n, clubEntry, fallbackGroup)).toBe("archived club plan");

    expect(history.summary("group_plan_archives", namedGroup, deI18n, names)).toBe("Winter · 3 Einträge");
    expect(history.summary("group_plan_archives", unnamedClub, deI18n, names)).toBe("2026-12-01 · 1 Eintrag");
    expect(history.actionLabel(deI18n, groupEntry)).toBe("archiviert");
    expect(history.tableLabel(deI18n, groupEntry, fallbackGroup)).toBe("archivierter Gruppenplan");
    expect(history.tableLabel(deI18n, clubEntry, fallbackGroup)).toBe("archivierter Clubplan");

    expect(history.summary("group_plan_archives", namedGroup, trI18n, names)).toBe("Winter · 3 kayıt");
    expect(history.summary("group_plan_archives", unnamedClub, trI18n, names)).toBe("2026-12-01 · 1 kayıt");
    expect(history.actionLabel(trI18n, groupEntry)).toBe("arşivlendi");
    expect(history.tableLabel(trI18n, groupEntry, fallbackGroup)).toBe("arşivlenmiş grup planı");
    expect(history.tableLabel(trI18n, clubEntry, fallbackGroup)).toBe("arşivlenmiş kulüp planı");
  });

  test("distinguish activation from archiving across en, de, tr with no spurious field diff and preserved Club labels", () => {
    const dottedEn = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    const deI18n = createI18n(localeSettings("de"), de);
    const trI18n = createI18n(localeSettings("tr"), tr);
    const fallbackGroup = () => "group" as const;

    const activatedGroup = {
      table: "group_plan_archives",
      action: "update" as const,
      before: null,
      after: { ...namedGroup, event: "activated", outgoing_archive_id: 99 },
    };
    const activatedClub = {
      table: "group_plan_archives",
      action: "update" as const,
      before: null,
      after: { ...unnamedClub, event: "activated", outgoing_archive_id: null },
    };

    expect(history.changes(activatedGroup)).toEqual([]);
    expect(history.changes(activatedClub)).toEqual([]);

    expect(history.actionLabel(i18n, activatedGroup)).toBe("activated");
    expect(history.tableLabel(i18n, activatedGroup, fallbackGroup)).toBe("archived group plan");
    expect(history.tableLabel(i18n, activatedClub, fallbackGroup)).toBe("archived club plan");
    expect(history.summary("group_plan_archives", activatedGroup.after, i18n, names)).toBe("Winter · 3 entries");
    expect(history.summary("group_plan_archives", activatedClub.after, dottedEn, names)).toBe("01.12.2026 · 1 entry");

    expect(history.actionLabel(deI18n, activatedGroup)).toBe("aktiviert");
    expect(history.tableLabel(deI18n, activatedClub, fallbackGroup)).toBe("archivierter Clubplan");
    expect(history.summary("group_plan_archives", activatedClub.after, deI18n, names)).toBe("2026-12-01 · 1 Eintrag");

    expect(history.actionLabel(trI18n, activatedGroup)).toBe("aktif yapıldı");
    expect(history.tableLabel(trI18n, activatedClub, fallbackGroup)).toBe("arşivlenmiş kulüp planı");
    expect(history.summary("group_plan_archives", activatedClub.after, trI18n, names)).toBe("2026-12-01 · 1 kayıt");
  });

  test("render rename diffs (including cleared name as none and archive-date summary) and delete entries across en, de, tr", () => {
    const deI18n = createI18n(localeSettings("de"), de);
    const trI18n = createI18n(localeSettings("tr"), tr);
    const fallbackGroup = () => "group" as const;

    const renamedBefore = { ...namedGroup, event: "renamed" };
    const renamedAfter = { ...namedGroup, name: "Spring", event: "renamed" };
    const clearedAfter = { ...namedGroup, name: null, event: "renamed" };
    const renameEntry = { table: "group_plan_archives", action: "update" as const, before: renamedBefore, after: renamedAfter };
    const clearEntry = { table: "group_plan_archives", action: "update" as const, before: renamedAfter, after: clearedAfter };
    const deleteClubEntry = {
      table: "group_plan_archives",
      action: "delete" as const,
      before: { ...unnamedClub, event: undefined },
      after: null,
    };

    expect(history.changes(renameEntry)).toEqual(["name"]);
    expect(history.changes(clearEntry)).toEqual(["name"]);
    expect(history.changes(deleteClubEntry)).toEqual([]);

    // English
    expect(history.actionLabel(i18n, renameEntry)).toBe("renamed");
    expect(history.value(i18n, names, "group_plan_archives", "name", "Winter")).toBe("Winter");
    expect(history.value(i18n, names, "group_plan_archives", "name", null)).toBe("none");
    expect(history.summary("group_plan_archives", clearedAfter, i18n, names)).toBe("2026-12-01 · 3 entries");
    expect(history.actionLabel(i18n, deleteClubEntry)).toBe("removed");
    // A delete reads as removed whatever event its last snapshot carried.
    expect(history.actionLabel(i18n, { ...deleteClubEntry, before: { ...unnamedClub, event: "renamed" } })).toBe("removed");
    // An unknown event reads as the plain action.
    expect(history.actionLabel(i18n, { ...renameEntry, after: { ...renamedAfter, event: "exploded" } })).toBe("changed");
    expect(history.tableLabel(i18n, deleteClubEntry, fallbackGroup)).toBe("archived club plan");
    expect(history.summary("group_plan_archives", deleteClubEntry.before, i18n, names)).toBe("2026-12-01 · 1 entry");

    // German
    expect(history.actionLabel(deI18n, renameEntry)).toBe("umbenannt");
    expect(history.value(deI18n, names, "group_plan_archives", "name", null)).toBe("keiner");
    expect(history.actionLabel(deI18n, deleteClubEntry)).toBe("entfernt");
    expect(history.tableLabel(deI18n, deleteClubEntry, fallbackGroup)).toBe("archivierter Clubplan");

    // Turkish
    expect(history.actionLabel(trI18n, renameEntry)).toBe("yeniden adlandırıldı");
    expect(history.value(trI18n, names, "group_plan_archives", "name", null)).toBe("yok");
    expect(history.actionLabel(trI18n, deleteClubEntry)).toBe("kaldırdı");
    expect(history.tableLabel(trI18n, deleteClubEntry, fallbackGroup)).toBe("arşivlenmiş kulüp planı");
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

  test("have their own Core kind, offered on Group/Club filters and not on student filters", () => {
    expect(history.moduleOf("announcements")).toBe("core");
    expect(history.tables({ kind: "announcements" })).toEqual(["announcements"]);
    expect(history.kinds({ module: "core" })).toContain("announcements");
    expect(history.tables({ module: "core", group: true })).toContain("announcements");
    expect(history.kinds({ student: true })).not.toContain("announcements");
  });

  test("belong to their Group or Club when targeted to one, else to no subject", () => {
    expect(history.subject("announcements", everyone)).toBeNull();
    expect(history.subject("announcements", datedStudents)).toBeNull();
    expect(history.subject("announcements", staffOnly)).toBeNull();
    expect(history.subject("announcements", clubPost)).toEqual({ type: "group", id: 5 });
  });

  test("read as title, audience (with Group/Club label when targeted), and optional Show until date", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    expect(history.summary("announcements", everyone, i18n, names)).toBe("Quiet hours · Everyone");
    expect(history.summary("announcements", datedStudents, dotted, names)).toBe("Dinner moved · All students · Show until: 31.12.2026");
    expect(history.summary("announcements", staffOnly, i18n, names)).toBe("Shift handover · All staff");
    expect(history.summary("announcements", clubPost, dotted, names)).toBe("Soldering lab · Club: Group 5 · Show until: 15.12.2026");
  });

  test("name what changed as announcement", () => {
    expect(history.tableLabel(i18n, { table: "announcements", action: "insert", before: null, after: everyone }, () => "group")).toBe(
      "announcement",
    );
  });

  test("list changed title, body and show_until fields, formatting audience_type, group_id and unset show_until cleanly", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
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

describe("Cycle entries", () => {
  const multiDay = { id: 1, first_day: "2026-12-01", last_day: "2026-12-28" };
  const singleDay = { id: 2, first_day: "2026-12-08", last_day: "2026-12-08" };

  test("belong to Core under their own kind, with no Student or Group filter support and no subject", () => {
    expect(history.moduleOf("cycles")).toBe("core");
    expect(history.tables({ kind: "cycles" })).toEqual(["cycles"]);
    expect(history.kinds({ module: "core" })).toContain("cycles");
    expect(history.kinds({ student: true })).not.toContain("cycles");
    expect(history.kinds({ group: true })).not.toContain("cycles");
    expect(history.subject("cycles", multiDay)).toBeNull();
  });

  test("summarize as a formatted date range (or single date) and format first_day / last_day changes", () => {
    const dotted = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);
    const deI18n = createI18n(localeSettings("de"), de);
    const trI18n = createI18n(localeSettings("tr"), tr);

    expect(history.summary("cycles", multiDay, dotted, names)).toBe("01.12.2026 – 28.12.2026");
    expect(history.summary("cycles", singleDay, dotted, names)).toBe("08.12.2026");

    expect(history.tableLabel(i18n, { table: "cycles", action: "insert", before: null, after: multiDay }, () => "group")).toBe(
      "cycle",
    );
    expect(history.tableLabel(deI18n, { table: "cycles", action: "insert", before: null, after: multiDay }, () => "group")).toBe(
      "Zyklus",
    );
    expect(history.tableLabel(trI18n, { table: "cycles", action: "insert", before: null, after: multiDay }, () => "group")).toBe(
      "döngü",
    );

    const before = { ...multiDay, updated_at: "a", updated_by: "u1" };
    const after = { id: 1, first_day: "2026-12-02", last_day: "2026-12-30", updated_at: "b", updated_by: "u2" };
    const entry = { table: "cycles", action: "update" as const, before, after };
    expect(history.changes(entry)).toEqual(["first_day", "last_day"]);
    expect(history.changes(entry).map((k) => i18n.t(history.fieldLabel("cycles", k)))).toEqual(["First day", "Last day"]);
    expect(history.value(dotted, names, "cycles", "first_day", "2026-12-02")).toBe("02.12.2026");
    expect(history.value(dotted, names, "cycles", "last_day", "2026-12-30")).toBe("30.12.2026");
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
