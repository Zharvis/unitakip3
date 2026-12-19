import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  DUTY_PLAN_TITLE_MAX,
  formatRoundTitle,
  isFairnessWindow,
  assignableCopy,
  diffPlanVersions,
  editedPublishedAt,
  parseChangedStudents,
  parsePlanEditorValues,
  planEditorDayTime,
  planHref,
  latestPlanOption,
  latestRound,
  publishedHref,
  publishedNotifiedCount,
  pastRoundPublishedAt,
  plannedRoundPublishAtForCycle,
  withStudents,
  validatePlanTitle,
  type DutyPlanMeta,
  type PublishedRound,
} from "./plans-model";

const planMeta = (
  id: number,
  status: DutyPlanMeta["status"] = "archived",
  title: string | null = null,
  publishedAt: string | null = "2026-10-01T10:00:00Z",
): DutyPlanMeta => ({
  id,
  publicId: `d${id}x2m8`,
  status,
  title,
  publishedAt,
  publishedBy: null,
  publishedByName: null,
  createdAt: "2026-10-01T09:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
});

describe("validatePlanTitle", () => {
  it("normalises blank/missing input to null and trims valid titles", () => {
    expect(validatePlanTitle(null)).toBeNull();
    expect(validatePlanTitle(undefined)).toBeNull();
    expect(validatePlanTitle("   \t\r\n  ")).toBeNull();
    expect(validatePlanTitle("  Autumn Rotation  ")).toBe("Autumn Rotation");
    expect(validatePlanTitle("a".repeat(DUTY_PLAN_TITLE_MAX))).toHaveLength(DUTY_PLAN_TITLE_MAX);
  });

  it("rejects titles longer than 120 characters with a UserError", () => {
    try {
      validatePlanTitle("a".repeat(DUTY_PLAN_TITLE_MAX + 1));
      expect.fail("expected UserError");
    } catch (err) {
      expect(err).toBeInstanceOf(UserError);
      expect((err as UserError).key).toBe("duties.errors.planTitleTooLong");
      expect((err as UserError).values).toEqual({ max: DUTY_PLAN_TITLE_MAX });
    }
  });
});

describe("formatRoundTitle", () => {
  const formatDate = (iso: string) => iso.slice(0, 10);

  it("formats titled rounds, untitled dated rounds, and undated rounds", () => {
    expect(formatRoundTitle(planMeta(1, "active", "Spring"), 4, formatDate)).toBe("Spring (#4)");
    expect(formatRoundTitle(planMeta(2, "active", "  "), 4, formatDate)).toBe("#4 · 2026-10-01");
    expect(formatRoundTitle(planMeta(3, "active", null, null), 4, formatDate)).toBe("#4");
    expect(formatRoundTitle(planMeta(4, "active", "R"), 12, formatDate, (n) => `N${n}`)).toBe(
      "R (#N12)",
    );
  });
});

describe("isFairnessWindow", () => {
  it("accepts only last10, last20, and all", () => {
    expect(isFairnessWindow("last10")).toBe(true);
    expect(isFairnessWindow("last20")).toBe(true);
    expect(isFairnessWindow("all")).toBe(true);
    expect(isFairnessWindow("recent")).toBe(false);
    expect(isFairnessWindow(null)).toBe(false);
  });
});

describe("parseChangedStudents", () => {
  it("maps the database's changed_students payload to ChangedStudent rows", () => {
    expect(
      parseChangedStudents([
        {
          student_id: "7",
          duty_type_ids: ["3", 1],
          duty_names: ["Kitchen", "Tea"],
          previous_duty_type_ids: [2],
          previous_duty_names: ["Hallway"],
          added_duty_type_ids: [3, 1],
        },
        { student_id: 9, duty_type_ids: [], duty_names: [] },
      ]),
    ).toEqual([
      {
        studentId: 7,
        dutyTypeIds: [3, 1],
        dutyNames: ["Kitchen", "Tea"],
        previousDutyTypeIds: [2],
        previousDutyNames: ["Hallway"],
      },
      { studentId: 9, dutyTypeIds: [], dutyNames: [], previousDutyTypeIds: [], previousDutyNames: [] },
    ]);
    expect(parseChangedStudents(null)).toEqual([]);
  });
});

describe("assignableCopy", () => {
  const student = (id: number, isActive = true) => ({ id, firstName: "S", lastName: String(id), isActive, groupIds: [] });
  const dutyType = (id: number, retiredAt: string | null = null) => ({
    id,
    name: `D${id}`,
    code: `D${id}`,
    description: null,
    areaId: 1,
    areaName: "Area",
    areaPosition: 0,
    position: id,
    retiredAt,
  });

  it("keeps only assignments of known active Students to known active Duty types", () => {
    expect(
      assignableCopy(
        [
          { studentId: 1, dutyTypeId: 10 },
          { studentId: 1, dutyTypeId: 11 },
          { studentId: 2, dutyTypeId: 10 },
          { studentId: 3, dutyTypeId: 10 },
          { studentId: 1, dutyTypeId: 12 },
        ],
        [student(1), student(2, false)],
        [dutyType(10), dutyType(11, "2026-01-01T00:00:00Z")],
      ),
    ).toEqual([{ studentId: 1, dutyTypeId: 10 }]);
  });
});

describe("withStudents", () => {
  it("adds the Students only Planned rounds name, keeping the page's own copy of the rest", () => {
    const s = (id: number, isActive = true) => ({ id, firstName: `S${id}`, lastName: "X", isActive, groupIds: [] });
    const page = [s(1), s(2)];
    expect(withStudents(page, [s(2, false), s(3, false)])).toEqual([s(1), s(2), s(3, false)]);
    expect(withStudents(page, [])).toBe(page);
  });
});

describe("plannedRoundPublishAtForCycle", () => {
  it.each([
    ["2027-02-01", "2027-01-31T23:00:00.000Z"],
    ["2027-07-01", "2027-06-30T22:00:00.000Z"],
  ])("a Cycle starting %s publishes at facility-local midnight (%s)", (firstDay, iso) => {
    expect(plannedRoundPublishAtForCycle({ firstDay })).toBe(iso);
  });
});

describe("pastRoundPublishedAt", () => {
  it.each([
    { day: "2026-01-15", time: undefined, iso: "2026-01-15T11:00:00.000Z" },
    { day: "2026-07-15", time: undefined, iso: "2026-07-15T10:00:00.000Z" },
    { day: "2026-07-15", time: "07:30", iso: "2026-07-15T05:30:00.000Z" },
  ])("$day $time in facility time is $iso", ({ day, time, iso }) => {
    expect(pastRoundPublishedAt(day, time)).toBe(iso);
  });
});

describe("editedPublishedAt", () => {
  const original = "2026-07-15T10:34:56.789123+00:00";
  it("shows the stored instant in the editor as its facility-local day and minute", () => {
    expect(planEditorDayTime(original)).toEqual({ day: "2026-07-15", time: "12:34" });
  });

  it.each([
    { name: "keeps the stored instant when day and time are unchanged", day: "2026-07-15", time: "12:34", iso: original },
    { name: "uses the new facility-local time when it changed", day: "2026-07-15", time: "12:35", iso: "2026-07-15T10:35:00.000Z" },
    { name: "uses the new facility-local day when it changed", day: "2026-07-14", time: "12:34", iso: "2026-07-14T10:34:00.000Z" },
  ])("$name", ({ day, time, iso }) => {
    expect(editedPublishedAt(original, day, time)).toBe(iso);
  });
});

describe("parsePlanEditorValues", () => {
  it("reads the title, the valid day and time (else null) and the assignments", () => {
    expect(
      parsePlanEditorValues({
        title: "  Week 3 ",
        day: "2026-07-15",
        time: "25:00",
        assignments: [{ studentId: 1, dutyTypeId: 10 }],
      }),
    ).toEqual({ title: "  Week 3 ", day: "2026-07-15", time: null, assignments: [{ studentId: 1, dutyTypeId: 10 }] });
  });

  it("refuses values whose title is not a string, instead of clearing the title", () => {
    expect(() => parsePlanEditorValues({ title: null, day: "", time: "", assignments: [] })).toThrow(UserError);
  });
});

describe("diffPlanVersions", () => {
  const dutyType = (id: number, position: number, areaPosition = 0) => ({
    id,
    name: `D${id}`,
    areaId: areaPosition + 1,
    areaName: `Area ${areaPosition}`,
    areaPosition,
    position,
  });
  // Canonical Duty order: 30 (area 0, pos 0), 10 (area 0, pos 1), 20 (area 1, pos 0).
  const dutyTypes = [dutyType(10, 1), dutyType(20, 0, 1), dutyType(30, 0)];
  // Display order of the Students: Cy (3), Ada (1), Ben (2, inactive).
  const students = [
    { id: 3, isActive: true },
    { id: 1, isActive: true },
    { id: 2, isActive: false },
  ];
  const at = "2026-03-01T11:00:00+00:00";
  const base = {
    title: "Spring",
    publishedAt: at,
    assignments: [
      { studentId: 1, dutyTypeId: 10 },
      { studentId: 2, dutyTypeId: 20 },
    ],
  };
  const unchanged = { students: [], title: null, publishedAt: null, notifiedStudentIds: [], unchanged: true };

  it.each([
    {
      name: "no change (title re-trimmed, publish time in another format)",
      after: { ...base, title: "  Spring ", publishedAt: "2026-03-01T11:00:00.000Z" },
      isActivePlan: false,
      expected: unchanged,
    },
    {
      name: "Duty types added and removed, in Student display order and canonical Duty order",
      after: {
        ...base,
        assignments: [
          { studentId: 1, dutyTypeId: 20 },
          { studentId: 1, dutyTypeId: 30 },
          { studentId: 3, dutyTypeId: 10 },
          { studentId: 3, dutyTypeId: 30 },
          { studentId: 2, dutyTypeId: 20 },
        ],
      },
      isActivePlan: false,
      expected: {
        ...unchanged,
        students: [
          { studentId: 3, addedDutyTypeIds: [30, 10], removedDutyTypeIds: [] },
          { studentId: 1, addedDutyTypeIds: [30, 20], removedDutyTypeIds: [10] },
        ],
        unchanged: false,
      },
    },
    {
      name: "a kept assignment of an inactive Student removed",
      after: { ...base, assignments: [{ studentId: 1, dutyTypeId: 10 }] },
      isActivePlan: false,
      expected: {
        ...unchanged,
        students: [{ studentId: 2, addedDutyTypeIds: [], removedDutyTypeIds: [20] }],
        unchanged: false,
      },
    },
    {
      name: "a title change, cleared to untitled",
      after: { ...base, title: "   " },
      isActivePlan: false,
      expected: { ...unchanged, title: { before: "Spring", after: null }, unchanged: false },
    },
    {
      name: "a publish-time change",
      after: { ...base, publishedAt: "2026-02-01T11:00:00.000Z" },
      isActivePlan: false,
      expected: {
        ...unchanged,
        publishedAt: { before: at, after: "2026-02-01T11:00:00.000Z" },
        unchanged: false,
      },
    },
    {
      name: "the active plan notifies only the active Students whose Duties changed",
      after: {
        ...base,
        title: "Spring!",
        assignments: [
          { studentId: 1, dutyTypeId: 30 },
          { studentId: 3, dutyTypeId: 10 },
        ],
      },
      isActivePlan: true,
      expected: {
        students: [
          { studentId: 3, addedDutyTypeIds: [10], removedDutyTypeIds: [] },
          { studentId: 1, addedDutyTypeIds: [30], removedDutyTypeIds: [10] },
          { studentId: 2, addedDutyTypeIds: [], removedDutyTypeIds: [20] },
        ],
        title: { before: "Spring", after: "Spring!" },
        publishedAt: null,
        notifiedStudentIds: [3, 1],
        unchanged: false,
      },
    },
  ])("$name", ({ after, isActivePlan, expected }) => {
    expect(diffPlanVersions(base, after, { isActivePlan, dutyTypes, students })).toEqual(expected);
  });
});

describe("publishedHref and publishedNotifiedCount", () => {
  it("carries how many Students were notified to /duties", () => {
    expect([publishedHref(4), publishedHref(0)]).toEqual(["/duties?published=4", "/duties?published=0"]);
  });

  it.each<[string | string[] | undefined, number | null]>([
    ["4", 4],
    ["0", 0],
    [undefined, null],
    ["", null],
    ["-1", null],
    ["2.5", null],
    ["abc", null],
    [["3", "5"], 3],
  ])("reads ?published=%j as %j", (value, expected) => {
    expect(publishedNotifiedCount(value)).toBe(expected);
  });
});

describe("latestRound", () => {
  const round = (n: number, status: DutyPlanMeta["status"]): PublishedRound => ({
    roundNumber: n,
    plan: planMeta(n, status),
    assignments: [],
  });

  it.each<[string, PublishedRound[], number | null]>([
    ["the active plan", [round(1, "archived"), round(2, "active")], 2],
    ["the newest archived plan with none active", [round(1, "archived"), round(2, "archived")], 2],
    ["nothing before the first publish", [], null],
  ])("is %s", (_, rounds, expected) => {
    expect(latestRound(rounds)?.roundNumber ?? null).toBe(expected);
  });
});

describe("latestPlanOption", () => {
  it("offers the latest plan by its id and round title, or nothing", () => {
    const formatDate = (iso: string) => iso.slice(0, 10);
    expect(latestPlanOption({ roundNumber: 3, plan: planMeta(9, "active", "Spring") }, formatDate)).toEqual({
      id: 9,
      label: "Spring (#3)",
    });
    expect(latestPlanOption(null, formatDate)).toBeNull();
  });
});

describe("planHref", () => {
  it("opens each plan under the menu entry it belongs to", () => {
    expect({
      active: planHref(planMeta(1, "active")),
      archived: planHref(planMeta(2, "archived")),
      planned: planHref(planMeta(3, "planned")),
      draft: planHref(planMeta(4, "draft")),
    }).toEqual({
      active: "/duties",
      archived: "/duties/archive/d2x2m8",
      planned: "/duties/draft/d3x2m8",
      draft: "/duties/draft",
    });
  });
});
