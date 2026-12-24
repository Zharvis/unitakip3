import { describe, expect, test } from "vitest";
import type { WeightedMark } from "./lists";
import type { ReportSort } from "./report-period";
import { buildReport, type ReportGroup, type ReportInput, type ReportStudent } from "./report-model";

const mark = (id: number, name: string, weight: number | null, retiredAt: string | null = null): WeightedMark => ({
  id,
  key: null,
  name,
  code: name.slice(0, 1).toLowerCase(),
  color: "#000000",
  position: id,
  onTap: false,
  retiredAt,
  weight,
});
const present = mark(1, "Present", 100);
const absent = mark(2, "Absent", 0);
const excused = mark(3, "Excused", null);
const late = mark(4, "Late", 75);
const trip = mark(5, "Trip", 50, "2026-01-01T00:00:00Z");
const old = mark(6, "Old", null, "2026-01-01T00:00:00Z");
const marks = [present, absent, excused, late, trip, old];

const alpha: ReportGroup = { id: 10, name: "Alpha", color: null, kind: "group" };
const beta: ReportGroup = { id: 20, name: "Beta", color: null, kind: "group" };
const chess: ReportGroup = { id: 30, name: "Chess", color: null, kind: "club" };

const student = (studentId: number, firstName: string, isActive = true): ReportStudent => ({
  studentId,
  publicId: `st${String(studentId).padStart(4, "0")}`,
  firstName,
  lastName: "X",
  name: `${firstName} X`,
  isActive,
});
const [ada, ben, cem, dee] = [student(1, "Ada"), student(2, "Ben"), student(3, "Cem"), student(4, "Dee", false)];

// 101 and 102 are on 1 Dec 2026 in Berlin (101 is 30 Nov in UTC), 103 and 104 on 2 Dec.
const rollCalls = [
  { id: 101, publicId: "rc101a", startedAt: "2026-11-30T23:30:00Z", title: "Night" },
  { id: 102, publicId: "rc102b", startedAt: "2026-12-01T06:00:00Z", title: "Morning" },
  { id: 103, publicId: "rc103c", startedAt: "2026-12-02T06:00:00Z", title: "Morning" },
  { id: 104, publicId: "rc104d", startedAt: "2026-12-02T10:00:00Z", title: null },
];
const cells = [
  { rollCallId: 101, studentId: ada.studentId, markId: present.id },
  { rollCallId: 101, studentId: ben.studentId, markId: late.id },
  { rollCallId: 101, studentId: cem.studentId, markId: null },
  { rollCallId: 101, studentId: dee.studentId, markId: absent.id },
  { rollCallId: 102, studentId: ada.studentId, markId: present.id },
  { rollCallId: 102, studentId: ben.studentId, markId: excused.id },
  { rollCallId: 103, studentId: ada.studentId, markId: trip.id },
  { rollCallId: 103, studentId: ben.studentId, markId: absent.id },
  { rollCallId: 104, studentId: cem.studentId, markId: present.id },
];

const input: ReportInput = {
  rollCalls,
  cells,
  students: [dee, cem, ben, ada],
  // Ben and Dee are also in the Chess Club, which never makes a section.
  memberships: [
    { studentId: ada.studentId, groupId: alpha.id },
    { studentId: ben.studentId, groupId: alpha.id },
    { studentId: ben.studentId, groupId: chess.id },
    { studentId: cem.studentId, groupId: beta.id },
    { studentId: dee.studentId, groupId: chess.id },
  ],
  groups: [beta, chess, alpha],
  marks,
  groupFilter: null,
  sort: "name",
  compare: (a, b) => a.localeCompare(b),
};

describe("buildReport", () => {
  test("counts each shown student's Roll calls, unmarked cells and marks, with their Attendance rate", () => {
    expect(buildReport(input).rows).toEqual([
      // Present, present, Trip (retired, still 50%).
      { ...ada, groupId: alpha.id, rollCalls: 3, unmarked: 0, counts: { 1: 2, 5: 1 }, rate: { percent: 250 / 3, counted: 3 } },
      // Excused is Not counted: late + absent over 2.
      { ...ben, groupId: alpha.id, rollCalls: 3, unmarked: 0, counts: { 2: 1, 3: 1, 4: 1 }, rate: { percent: 37.5, counted: 2 } },
      { ...cem, groupId: beta.id, rollCalls: 2, unmarked: 1, counts: { 1: 1 }, rate: { percent: 100, counted: 1 } },
      { ...dee, groupId: null, rollCalls: 1, unmarked: 0, counts: { 2: 1 }, rate: { percent: 0, counted: 1 } },
    ]);
  });

  test.each<{ label: string; memberships: ReportInput["memberships"]; sections: [number | null, string[], number | null][]; headed: boolean }>([
    {
      label: "sections by Group A–Z (Clubs ignored), no Group last, with equal-weight averages",
      memberships: input.memberships,
      sections: [
        [alpha.id, ["Ada", "Ben"], (250 / 3 + 37.5) / 2],
        [beta.id, ["Cem"], 100],
        [null, ["Dee"], 0],
      ],
      headed: true,
    },
    {
      label: "one unheaded section when nobody is in a Group",
      memberships: [{ studentId: dee.studentId, groupId: chess.id }],
      sections: [[null, ["Ada", "Ben", "Cem", "Dee"], (250 / 3 + 37.5 + 100 + 0) / 4]],
      headed: false,
    },
  ])("$label", ({ memberships, sections, headed }) => {
    const report = buildReport({ ...input, memberships });

    expect(report.sections.map((s) => [s.group?.id ?? null, s.students.map((r) => r.firstName), s.average])).toEqual(sections);
    expect(report.headed).toBe(headed);
    expect(report.overallAverage).toBe((250 / 3 + 37.5 + 100 + 0) / 4);
  });

  test.each<{ label: string; groupFilter: number | null; students: string[]; rollCalls: number[]; columns: number[] }>([
    {
      label: "without a Group filter, shows everyone and a retired mark given in the period",
      groupFilter: null,
      students: ["Ada", "Ben", "Cem", "Dee"],
      rollCalls: [101, 102, 103, 104],
      columns: [present.id, absent.id, excused.id, late.id, trip.id],
    },
    {
      label: "a Club filter matches its Members, drops Roll calls none of them were in and the retired mark only others got",
      groupFilter: chess.id,
      students: ["Ben", "Dee"],
      rollCalls: [101, 102, 103],
      columns: [present.id, absent.id, excused.id, late.id],
    },
  ])("$label", ({ groupFilter, students, rollCalls, columns }) => {
    const report = buildReport({ ...input, groupFilter });

    expect(report.rows.map((r) => r.firstName)).toEqual(students);
    expect(report.matrix.rollCalls.map((rc) => rc.id)).toEqual(rollCalls);
    expect(report.columns.map((m) => m.id)).toEqual(columns);
    expect(report.matrix.marks).toEqual(report.columns);
  });

  test("lays the matrix out by facility-local day with each shown student's cells and pooled Roll call rates", () => {
    const report = buildReport(input);

    expect(report.matrix.days.map((d) => [d.day, d.rollCalls.map((rc) => rc.id)])).toEqual([
      ["2026-12-01", [101, 102]],
      ["2026-12-02", [103, 104]],
    ]);
    expect(report.matrix.rollCalls[0]).toEqual({
      id: 101,
      publicId: "rc101a",
      day: "2026-12-01",
      startedAt: "2026-11-30T23:30:00Z",
      title: "Night",
    });
    expect(report.matrix.cells).toEqual({
      1: { 101: present.id, 102: present.id, 103: trip.id },
      2: { 101: late.id, 102: excused.id, 103: absent.id },
      3: { 101: null, 104: present.id },
      4: { 101: absent.id },
    });
    expect(report.rollCallRates).toEqual({ 101: 175 / 3, 102: 100, 103: 25, 104: 100 });
  });

  test.each<{ sort: ReportSort; order: string[] }>([
    { sort: "name", order: ["Ada", "Bo", "Cem", "Eli", "Zoe"] },
    // Lowest rate first, ties by name, students without a rate last.
    { sort: "rate", order: ["Cem", "Bo", "Eli", "Ada", "Zoe"] },
  ])("orders each section by $sort", ({ sort, order }) => {
    const people = [student(1, "Zoe"), student(2, "Eli"), student(3, "Bo"), student(4, "Ada"), student(5, "Cem")];
    const report = buildReport({
      ...input,
      rollCalls: rollCalls.slice(0, 2),
      cells: [
        { rollCallId: 101, studentId: 1, markId: null },
        { rollCallId: 101, studentId: 2, markId: present.id },
        { rollCallId: 101, studentId: 3, markId: present.id },
        { rollCallId: 101, studentId: 4, markId: null },
        { rollCallId: 101, studentId: 5, markId: absent.id },
        { rollCallId: 102, studentId: 2, markId: absent.id },
        { rollCallId: 102, studentId: 3, markId: absent.id },
      ],
      students: people,
      memberships: [],
      sort,
    });

    expect(report.sections.map((s) => s.students.map((r) => r.firstName))).toEqual([order]);
  });

  test("is empty without Roll calls", () => {
    expect(buildReport({ ...input, rollCalls: [], cells: [], students: [], memberships: [] })).toEqual({
      rows: [],
      sections: [],
      headed: false,
      columns: [present, absent, excused, late],
      overallAverage: null,
      matrix: { rollCalls: [], days: [], marks: [], cells: {} },
      rollCallRates: {},
    });
  });
});
