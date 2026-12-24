import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { config as proxyConfig } from "@/proxy";
import type { WeightedMark } from "./lists";
import type { RateCell } from "./rate";
import { buildReport, type MatrixDayGroup, type RawMatrixRollCall, type ReportSection } from "./report-model";
import {
  buildExportFilename,
  computeJpegLayout,
  computeMarkColors,
  computeSafeCanvasScale,
  DESKTOP_CANVAS_LIMITS,
  MOBILE_SAFARI_CANVAS_LIMITS,
  paginatePdfReport,
  PDF_METRICS,
  sliceColumnsByDay,
  sliceRowsPreventOrphans,
  slugifyAscii,
  truncateText,
  wrapTextLines,
  type ExportReportInput,
  type ExportRow,
} from "./report-export-model";
import { renderReportPdf } from "./report-export-pdf";

const MARKS: WeightedMark[] = [
  { id: 1, key: "present", name: "Present", code: "p", color: "#2e8b57", weight: 100, position: 1, onTap: true, retiredAt: null },
  { id: 2, key: "absent", name: "Absent", code: "a", color: "#c93b3b", weight: 0, position: 2, onTap: true, retiredAt: null },
  { id: 3, key: "excused", name: "Excused", code: "e", color: "#4b83c3", weight: null, position: 3, onTap: false, retiredAt: null },
  { id: 4, key: null, name: "Late", code: "l", color: "#e5a910", weight: 75, position: 4, onTap: false, retiredAt: null },
];

const fakeMeasurers = {
  regular: (text: string, size: number) => text.length * size * 0.52,
  bold: (text: string, size: number) => text.length * size * 0.56,
};

function makeInput({
  studentCount = 6,
  dayCount = 4,
  rollCallsPerDay = 2,
  headed = true,
}: {
  studentCount?: number;
  dayCount?: number;
  rollCallsPerDay?: number;
  headed?: boolean;
} = {}): ExportReportInput {
  const rawRollCalls: RawMatrixRollCall[] = [];
  let rcId = 1;
  for (let d = 0; d < dayCount; d += 1) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const isoDay = dt.toISOString().slice(0, 10);
    for (let r = 0; r < rollCallsPerDay; r += 1) {
      rawRollCalls.push({
        id: rcId,
        publicId: `rc${String(rcId).padStart(4, "0")}`,
        startedAt: `${isoDay}T${String(8 + r * 6).padStart(2, "0")}:00:00+01:00`,
        title: r === 0 ? "Akşam Yoklaması" : "Sabah Kontrolü",
      });
      rcId += 1;
    }
  }

  const students = Array.from({ length: studentCount }, (_, idx) => {
    const id = idx + 1;
    const isTurkish = idx % 3 === 0;
    const isGerman = idx % 3 === 1;
    const firstName = isTurkish ? "Şükrü" : isGerman ? "Jürgen" : "Maximilian";
    const lastName = isTurkish ? `Çağlar-${id}` : isGerman ? `Müller-Großmann-${id}` : `Van Der Berg-${id}`;
    return {
      studentId: id,
      publicId: `st${String(id).padStart(4, "0")}`,
      firstName,
      lastName,
      name: `${firstName} ${lastName}`,
      isActive: idx !== studentCount - 1,
      groupId: headed ? (idx < Math.ceil(studentCount / 2) ? 10 : 20) : null,
      rollCalls: rawRollCalls.length,
      unmarked: idx === 0 ? 1 : 0,
      counts: { 1: Math.max(0, rawRollCalls.length - 2), 2: 1, 3: 1 },
      rate: idx === 1 ? null : { percent: idx % 2 === 0 ? 94 : 68, counted: Math.max(1, rawRollCalls.length - 1) },
    };
  });

  const rawEntries: RateCell[] = [];
  for (const rc of rawRollCalls) {
    for (const s of students) {
      // Leave one student out of the first Roll call to exercise "not in roll call" styling.
      if (rc.id === 1 && s.studentId === 2) continue;
      // Leave one student unmarked on the second Roll call.
      const markId =
        rc.id === 2 && s.studentId === 1
          ? null
          : MARKS[(rc.id + s.studentId) % MARKS.length].id;
      rawEntries.push({ rollCallId: rc.id, studentId: s.studentId, markId });
    }
  }

  const { matrix } = buildReport({
    rollCalls: rawRollCalls,
    cells: rawEntries,
    students,
    memberships: [],
    groups: [],
    marks: MARKS,
    groupFilter: null,
    sort: "name",
    compare: (a, b) => a.localeCompare(b),
  });
  const half = Math.ceil(students.length / 2);
  const sections: ReportSection[] = headed
    ? [
        {
          group: { id: 10, name: "Study hall B", color: "#2e8b57", kind: "group" },
          students: students.slice(0, half),
          average: 88,
        },
        {
          group: { id: 20, name: "Übungsgruppe", color: "#4b83c3", kind: "group" },
          students: students.slice(half),
          average: 72,
        },
      ]
    : [{ group: null, students, average: 81 }];

  return {
    matrix,
    sections,
    headed,
    levels: { lower: 75, upper: 90 },
    overallAverage: 81,
    rollCallRates: Object.fromEntries(matrix.rollCalls.map((rc) => [rc.id, rc.id % 2 === 0 ? 70 : null])),
    period: { from: "2026-12-01", to: "2026-12-31" },
    filterParts: ["Study hall B", "Sorted by Attendance rate"],
    groupName: "Study hall B",
    titleName: null,
    labels: {
      title: "Attendance report",
      periodRange: "01.12.2026 – 31.12.2026",
      rollCallCount: `${matrix.rollCalls.length} roll calls`,
      studentCol: "Student",
      rateCol: "Rate",
      averageRow: "Average",
      inactiveBadge: "Inactive",
      noGroup: "No group",
      untitled: "Untitled",
      exportedAt: "Exported on 07.12.2026 12:45",
      pageOf: (page, total) => `Page ${page} of ${total}`,
      formatDayHeader: (isoDay) => `${isoDay.slice(8, 10)}.${isoDay.slice(5, 7)}`,
      formatPercent: (value) => `${Math.round(value)}%`,
      formatNumber: (value) => String(value),
    },
  };
}

describe("buildExportFilename & slugifyAscii", () => {
  it("transliterates Turkish and German diacritics into ASCII-safe filenames", () => {
    expect(slugifyAscii("Şükrü Çağlar — Straße 12")).toBe("sukru-caglar-strasse-12");
    expect(slugifyAscii("İbrahim Gündüz (Işık)")).toBe("ibrahim-gunduz-isik");
  });

  it("names the file after the localized Report title, the period and optional filters", () => {
    const period = { from: "2026-12-01", to: "2026-12-31" };
    expect(buildExportFilename({ name: "Yoklama raporu", period, ext: "pdf" })).toBe(
      "yoklama-raporu-2026-12-01_2026-12-31.pdf",
    );
    expect(buildExportFilename({ name: "Anwesenheitsbericht", period, ext: "csv" })).toBe(
      "anwesenheitsbericht-2026-12-01_2026-12-31.csv",
    );
    expect(
      buildExportFilename({
        name: "Attendance report",
        period,
        groupName: "Study hall B",
        titleName: "Akşam Yoklaması",
        ext: "jpg",
      }),
    ).toBe("attendance-report-2026-12-01_2026-12-31-study-hall-b-aksam-yoklamasi.jpg");
  });
});

describe("computeMarkColors", () => {
  it("produces light tinted backgrounds and darker contrast-safe foregrounds", () => {
    const green = computeMarkColors("#2e8b57");
    const yellow = computeMarkColors("#f5e027");
    const fallback = computeMarkColors(null);

    // Background should stay very light (washed over white).
    expect(green.bg[0]).toBeGreaterThan(0.8);
    // Bright yellow foreground is darkened sufficiently against white/soft wash.
    expect(yellow.fg[0]).toBeLessThan(0.7);
    expect(fallback.bg[0]).toBeGreaterThan(0.85);
  });
});

describe("wrapTextLines & truncateText", () => {
  const measure = (s: string) => s.length * 6;

  it("keeps short text on one line and wraps longer full names across two lines", () => {
    expect(wrapTextLines("Ada Lovelace", 100, measure, 2)).toEqual(["Ada Lovelace"]);
    expect(wrapTextLines("Maximilian Alexander Von Humboldt", 100, measure, 2)).toEqual([
      "Maximilian",
      "Alexander Von H…",
    ]);
  });

  it("truncates cleanly with an ellipsis when exceeding maxWidth", () => {
    expect(truncateText("Evening roll call", 60, measure)).toBe("Evening r…");
  });
});

describe("sliceColumnsByDay", () => {
  function makeDay(day: string, count: number): MatrixDayGroup {
    return {
      day,
      rollCalls: Array.from({ length: count }, (_, i) => ({
        id: Number(day.replaceAll("-", "")) * 10 + i,
        publicId: `d${day.slice(5, 7)}${day.slice(8, 10)}${i}a`,
        day,
        startedAt: `${day}T09:00:00+01:00`,
        title: `RC ${i + 1}`,
      })),
    };
  }

  it("keeps days intact when moving to a new horizontal slice", () => {
    const days = [makeDay("2026-12-01", 3), makeDay("2026-12-02", 3), makeDay("2026-12-03", 2)];
    const slices = sliceColumnsByDay(days, 5);
    expect(slices).toHaveLength(2);
    expect(slices[0].days.map((d) => d.day)).toEqual(["2026-12-01"]);
    expect(slices[1].days.map((d) => d.day)).toEqual(["2026-12-02", "2026-12-03"]);
  });

  it("splits an oversized single day into clean chunks without dropping Roll calls", () => {
    const days = [makeDay("2026-12-01", 7)];
    const slices = sliceColumnsByDay(days, 3);
    expect(slices.map((s) => s.rollCalls.length)).toEqual([3, 3, 1]);
  });
});

describe("sliceRowsPreventOrphans", () => {
  function makeGroup(id: number): ExportRow {
    return {
      kind: "group",
      groupId: id,
      name: `Group ${id}`,
      color: null,
      countLabel: "4",
      average: 85,
      averageBand: "yellow",
      averageLabel: "85%",
      height: 20,
    };
  }

  function makeStudent(id: number): ExportRow {
    return {
      kind: "student",
      studentId: id,
      rowNumLabel: String(id),
      nameLines: [`Student ${id}`],
      isActive: true,
      inactiveOnOwnLine: false,
      rate: 92,
      rateBand: "green",
      rateLabel: "92%",
      height: 20,
    };
  }

  it("pushes a Group heading to the next page when fewer than 2 student rows fit beneath it", () => {
    const rows: ExportRow[] = [
      makeGroup(1),
      makeStudent(1),
      makeStudent(2),
      makeStudent(3),
      makeGroup(2), // Only 20pt left on page 1 (cap 100): needs 20 + 40 = 60 -> must move!
      makeStudent(4),
      makeStudent(5),
    ];
    const slices = sliceRowsPreventOrphans(rows, {
      firstBandBodyH: 100,
      otherBandBodyH: 120,
      avgRowH: 20,
    });

    expect(slices).toHaveLength(2);
    expect(slices[0].rows.map((r) => (r.kind === "group" ? `G${r.groupId}` : `S${r.studentId}`))).toEqual([
      "G1",
      "S1",
      "S2",
      "S3",
    ]);
    expect(slices[0].showAverageRow).toBe(false);
    expect(slices[1].rows.map((r) => (r.kind === "group" ? `G${r.groupId}` : `S${r.studentId}`))).toEqual([
      "G2",
      "S4",
      "S5",
    ]);
    expect(slices[1].showAverageRow).toBe(true);
  });

  it("keeps the Average row attached on the final slice instead of overflowing", () => {
    const rows: ExportRow[] = [makeStudent(1), makeStudent(2), makeStudent(3), makeStudent(4), makeStudent(5)];
    // 5 rows * 20 = 100 exactly fills page 1, leaving no room for avgRowH (20) -> pulls last row to page 2.
    const slices = sliceRowsPreventOrphans(rows, {
      firstBandBodyH: 100,
      otherBandBodyH: 100,
      avgRowH: 20,
    });
    expect(slices).toHaveLength(2);
    expect(slices[0].rows).toHaveLength(4);
    expect(slices[0].showAverageRow).toBe(false);
    expect(slices[1].rows).toHaveLength(1);
    expect(slices[1].showAverageRow).toBe(true);
  });
});

describe("paginatePdfReport", () => {
  it("orders 2D splits across-then-down with full header only on page 1 and Average only on the final vertical band", () => {
    // 25 students * 40 roll calls -> guarantees both horizontal (>=2) and vertical (>=2) splits.
    const input = makeInput({ studentCount: 25, dayCount: 20, rollCallsPerDay: 2 });
    const plan = paginatePdfReport(input, fakeMeasurers);

    expect(plan.colSliceCount).toBeGreaterThanOrEqual(2);
    expect(plan.rowSliceCount).toBeGreaterThanOrEqual(2);
    expect(plan.pages).toHaveLength(plan.colSliceCount * plan.rowSliceCount);

    // Across-then-down: page 1 is (row 0, col 0), page 2 is (row 0, col 1), etc.
    expect(plan.pages[0]).toMatchObject({ pageNumber: 1, rowSliceIndex: 0, colSliceIndex: 0, isFirstPage: true });
    expect(plan.pages[1]).toMatchObject({ pageNumber: 2, rowSliceIndex: 0, colSliceIndex: 1, isFirstPage: false });

    const firstSecondBand = plan.pages[plan.colSliceCount];
    expect(firstSecondBand).toMatchObject({ rowSliceIndex: 1, colSliceIndex: 0, isFirstPage: false });

    // Only the final vertical band displays the bottom Average row.
    for (const p of plan.pages) {
      expect(p.showAverageRow).toBe(p.rowSliceIndex === plan.rowSliceCount - 1);
    }
  });
});

describe("computeSafeCanvasScale & computeJpegLayout", () => {
  it("uses 2x by default and steps down gracefully for large tables", () => {
    expect(computeSafeCanvasScale(1200, 900, DESKTOP_CANVAS_LIMITS)).toEqual({
      ok: true,
      scale: 2,
      pixelWidth: 2400,
      pixelHeight: 1800,
    });
    expect(computeSafeCanvasScale(2500, 1200, MOBILE_SAFARI_CANVAS_LIMITS)).toEqual({
      ok: true,
      scale: 1.5,
      pixelWidth: 3750,
      pixelHeight: 1800,
    });
  });

  it("rejects impossibly huge tables so the UI can recommend PDF export", () => {
    expect(computeSafeCanvasScale(22_000, 3_000, DESKTOP_CANVAS_LIMITS)).toEqual({
      ok: false,
      reason: "too-large",
    });

    const hugeInput = makeInput({ studentCount: 40, dayCount: 150, rollCallsPerDay: 2 });
    const mobileLayout = computeJpegLayout(hugeInput, fakeMeasurers, MOBILE_SAFARI_CANVAS_LIMITS);
    expect(mobileLayout).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("renderReportPdf (end-to-end vector PDF with bundled Nunito Sans TTF)", () => {
  const regular = new Uint8Array(readFileSync(path.join(process.cwd(), "public/fonts/nunito-sans-regular.ttf")));
  const bold = new Uint8Array(readFileSync(path.join(process.cwd(), "public/fonts/nunito-sans-bold.ttf")));

  it("renders a valid multi-page Landscape A4 PDF with Turkish & German glyphs", async () => {
    const input = makeInput({ studentCount: 24, dayCount: 20, rollCallsPerDay: 2 });
    const bytes = await renderReportPdf(input, { regular, bold });

    const parsed = await PDFDocument.load(bytes);
    const pages = parsed.getPages();
    expect(pages.length).toBeGreaterThanOrEqual(4);
    for (const page of pages) {
      const { width, height } = page.getSize();
      expect(width).toBeCloseTo(PDF_METRICS.pageW, 1);
      expect(height).toBeCloseTo(PDF_METRICS.pageH, 1);
    }
  });
});

describe("proxy static font bypass", () => {
  it("does not intercept bundled PDF TTF fonts in public/fonts/ while still matching app pages", () => {
    const pattern = new RegExp(`^${proxyConfig.matcher[0]}$`);
    expect(pattern.test("/fonts/nunito-sans-regular.ttf")).toBe(false);
    expect(pattern.test("/attendance/report")).toBe(true);
  });
});
