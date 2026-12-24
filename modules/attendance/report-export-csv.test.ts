import { describe, expect, it } from "vitest";
import type { WeightedMark } from "./lists";
import { buildReport, type ReportSection } from "./report-model";
import type { ExportReportInput } from "./report-export-model";
import { buildReportCsv, csvDelimiterFor, type CsvLabels } from "./report-export-csv";

const MARKS: WeightedMark[] = [
  { id: 1, key: "present", name: "Var", code: "v", color: "#2e8b57", weight: 100, position: 1, onTap: true, retiredAt: null },
  { id: 2, key: "absent", name: "Yok", code: "y", color: "#c93b3b", weight: 0, position: 2, onTap: true, retiredAt: null },
];

const STUDENTS = [
  { studentId: 1, publicId: "s1", firstName: "Şükrü", lastName: "Çağlar", name: "Şükrü Çağlar", isActive: true },
  { studentId: 2, publicId: "s2", firstName: "Ali", lastName: "Kaya; \"Jr\"", name: "Ali Kaya; \"Jr\"", isActive: false },
];

function makeInput({ headed }: { headed: boolean }): ExportReportInput {
  const { matrix } = buildReport({
    rollCalls: [
      { id: 1, publicId: "r1", startedAt: "2026-12-01T07:00:00Z", title: "Sabah" },
      { id: 2, publicId: "r2", startedAt: "2026-12-01T19:30:00Z", title: null },
    ],
    cells: [
      { rollCallId: 1, studentId: 1, markId: 1 },
      { rollCallId: 1, studentId: 2, markId: null },
      { rollCallId: 2, studentId: 1, markId: 2 },
    ],
    students: STUDENTS,
    memberships: [],
    groups: [],
    marks: MARKS,
    groupFilter: null,
    sort: "name",
    compare: (a, b) => a.localeCompare(b),
  });
  const rows = STUDENTS.map((s, i) => ({
    ...s,
    groupId: null,
    rollCalls: 2,
    unmarked: i,
    counts: {},
    rate: i === 0 ? { percent: 50, counted: 2 } : null,
  }));
  const sections: ReportSection[] = headed
    ? [
        { group: { id: 10, name: "Oda 1", color: null, kind: "group" }, students: [rows[0]], average: 50 },
        { group: null, students: [rows[1]], average: null },
      ]
    : [{ group: null, students: rows, average: 50 }];
  return {
    matrix,
    sections,
    headed,
    levels: { lower: 75, upper: 90 },
    overallAverage: 50,
    rollCallRates: { 1: 100, 2: null },
    period: { from: "2026-12-01", to: "2026-12-31" },
    filterParts: [],
    groupName: null,
    titleName: null,
    labels: {
      title: "Yoklama raporu",
      periodRange: "01.12.2026 – 31.12.2026",
      rollCallCount: "2 yoklama",
      studentCol: "Talebe",
      rateCol: "Oran",
      averageRow: "Ortalama",
      inactiveBadge: "Pasif",
      noGroup: "Grup yok",
      untitled: "Başlıksız",
      exportedAt: "",
      pageOf: () => "",
      formatDayHeader: (d) => d,
      formatPercent: (v) => `%${Math.round(v)}`,
      formatNumber: (v) => String(v),
    },
  };
}

const LABELS: CsvLabels = {
  numberCol: "No",
  groupCol: "Grup",
  unmarked: "İşaretsiz",
  formatDate: (day) => day.split("-").reverse().join("."),
  formatTime: (iso) => iso.slice(11, 16),
};

describe("buildReportCsv", () => {
  it("starts with a UTF-8 byte order mark so Excel reads Turkish characters", () => {
    const csv = buildReportCsv(makeInput({ headed: false }), LABELS, ";");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it("writes one row per student with each Roll call's mark name, unmarked and not-in cells, and the rate", () => {
    const csv = buildReportCsv(makeInput({ headed: false }), LABELS, ";");
    expect(csv.slice(1).split("\r\n")).toEqual([
      "No;Talebe;01.12.2026 07:00 Sabah;01.12.2026 19:30 Başlıksız;Oran",
      "1;Şükrü Çağlar;Var;Yok;%50",
      '2;"Ali Kaya; ""Jr""";İşaretsiz;;—',
      "Ortalama;;%100;—;%50",
    ]);
  });

  it("adds a Group column when the Report is split into Group sections", () => {
    const csv = buildReportCsv(makeInput({ headed: true }), LABELS, ",");
    expect(csv.slice(1).split("\r\n")).toEqual([
      "No,Talebe,Grup,01.12.2026 07:00 Sabah,01.12.2026 19:30 Başlıksız,Oran",
      "1,Şükrü Çağlar,Oda 1,Var,Yok,%50",
      '2,"Ali Kaya; ""Jr""",Grup yok,İşaretsiz,,—',
      "Ortalama,,,%100,—,%50",
    ]);
  });

  it.each([
    { name: "=HYPERLINK(1)", cell: "'=HYPERLINK(1)" },
    { name: "\t=1+1", cell: "'\t=1+1" },
    { name: "\r=1+1", cell: '"\'\r=1+1"' },
  ])("defuses a cell a spreadsheet would run as a formula ($name)", ({ name, cell }) => {
    const input = makeInput({ headed: false });
    input.sections[0].students[0] = { ...input.sections[0].students[0], name };
    const csv = buildReportCsv(input, LABELS, ";");
    expect(csv.split("\r\n")[1]).toBe(`1;${cell};Var;Yok;%50`);
  });
});

describe("csvDelimiterFor", () => {
  it("uses a semicolon where the decimal separator is a comma, as Excel does", () => {
    expect(csvDelimiterFor("1,5")).toBe(";");
    expect(csvDelimiterFor("1.5")).toBe(",");
  });
});
