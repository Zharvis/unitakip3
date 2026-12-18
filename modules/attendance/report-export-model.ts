// Pure, client- and test-safe layout, colour, filename, and pagination model shared by the
// Attendance Report Table exporters (vector PDF and Canvas JPEG; ADR 0013).
import { band, type Band, type Levels } from "./rate";
import type { WeightedMark } from "./lists";
import type { MatrixDayGroup, MatrixRollCall, ReportMatrix, ReportSection } from "./report-model";
import type { Period } from "./report-period";

/** Normalized sRGB triple in [0, 1], usable by both pdf-lib (`rgb(r, g, b)`) and Canvas CSS. */
export type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string): Rgb | null {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  return null;
}

export function rgbToCss([r, g, b]: Rgb): string {
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

export function mixRgb(a: Rgb, b: Rgb, ratioOfA: number): Rgb {
  const t = Math.max(0, Math.min(1, ratioOfA));
  return [
    a[0] * t + b[0] * (1 - t),
    a[1] * t + b[1] * (1 - t),
    a[2] * t + b[2] * (1 - t),
  ];
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Fixed light-mode palette matching `app/globals.css` so exports always print cleanly and look
 * identical regardless of the staff member's Dark mode preference (ADR 0013).
 */
export const EXPORT_PALETTE = {
  surface: [1, 1, 1] as Rgb,
  ground: [0.969, 0.969, 0.969] as Rgb, // ~#f7f7f7
  sunken: [0.922, 0.922, 0.922] as Rgb, // ~#ebebeb
  notInRollCall: [0.961, 0.961, 0.961] as Rgb, // subtle bg-ground tint
  inkStrong: [0.09, 0.09, 0.09] as Rgb, // ~#171717
  ink: [0.165, 0.165, 0.165] as Rgb, // ~#2a2a2a
  mute: [0.36, 0.36, 0.36] as Rgb, // ~#5c5c5c
  faint: [0.46, 0.46, 0.46] as Rgb, // ~#757575
  grid: [0.855, 0.855, 0.855] as Rgb, // ~#dadada
  gridStrong: [0.69, 0.69, 0.69] as Rgb, // ~#b0b0b0
  roomDefault: [0.561, 0.561, 0.561] as Rgb, // #8f8f8f
  bands: {
    green: { bg: [0.902, 0.961, 0.918] as Rgb, fg: [0.114, 0.478, 0.227] as Rgb },
    yellow: { bg: [0.992, 0.953, 0.863] as Rgb, fg: [0.588, 0.365, 0.031] as Rgb },
    red: { bg: [0.988, 0.91, 0.906] as Rgb, fg: [0.725, 0.169, 0.153] as Rgb },
  } as Record<Band, { bg: Rgb; fg: Rgb }>,
} as const;

/**
 * Light-mode mark cell colours mirroring `.mark-cell` in `app/globals.css`: soft tinted background
 * (~17% mark colour over white) and high-contrast foreground derived from the mark colour.
 */
export function computeMarkColors(color: string | null | undefined): { bg: Rgb; fg: Rgb } {
  const base = (color ? hexToRgb(color) : null) ?? EXPORT_PALETTE.roomDefault;
  const bg = mixRgb(base, EXPORT_PALETTE.surface, 0.18);
  // Keep foreground comfortably dark (contrast-safe on the soft wash), even for yellow/bright marks.
  const lum = relativeLuminance(base);
  const fgRatio = lum > 0.55 ? 0.38 : lum > 0.3 ? 0.56 : 0.72;
  const fg = mixRgb(base, EXPORT_PALETTE.ink, fgRatio);
  return { bg, fg };
}

export function resolveDotColor(color: string | null | undefined): Rgb {
  return (color ? hexToRgb(color) : null) ?? EXPORT_PALETTE.roomDefault;
}

/** Transliterates Turkish/German/Latin diacritics into an ASCII-safe kebab-case slug. */
export function slugifyAscii(value: string, maxLen = 32): string {
  const mapped = value
    .replaceAll("ß", "ss")
    .replaceAll("ẞ", "ss")
    .replaceAll("İ", "i")
    .replaceAll("I", "i")
    .replaceAll("ı", "i")
    .replaceAll("ğ", "g")
    .replaceAll("Ğ", "g")
    .replaceAll("ş", "s")
    .replaceAll("Ş", "s")
    .replaceAll("ç", "c")
    .replaceAll("Ç", "c")
    .replaceAll("ö", "o")
    .replaceAll("Ö", "o")
    .replaceAll("ü", "u")
    .replaceAll("Ü", "u")
    .replaceAll("ä", "a")
    .replaceAll("Ä", "a");

  return mapped
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/, "");
}

/**
 * Builds a predictable, ASCII-safe download filename for an Attendance Report export, starting
 * with the localized Report title (`name`, e.g. "Yoklama raporu" -> "yoklama-raporu").
 */
export function buildExportFilename({
  name,
  period,
  groupName,
  titleName,
  ext,
}: {
  name: string;
  period: Period;
  groupName?: string | null;
  titleName?: string | null;
  ext: "pdf" | "jpg" | "csv";
}): string {
  const parts = [`${slugifyAscii(name, 40) || "report"}-${period.from}_${period.to}`];
  const groupSlug = groupName ? slugifyAscii(groupName, 28) : "";
  const titleSlug = titleName ? slugifyAscii(titleName, 28) : "";
  if (groupSlug) parts.push(groupSlug);
  if (titleSlug) parts.push(titleSlug);
  return `${parts.join("-")}.${ext}`;
}

/** "04.12.2026" -> "04.12", "2026-12-04" -> "12-04": the facility date format minus its year. */
export function withoutYear(date: string): string {
  return date.replace(/^\d{4}\D|\D\d{4}$/, "");
}

export type TextMeasurer = (text: string) => number;

/** Truncates text with an ellipsis (`…`) so its measured width fits within `maxWidth`. */
export function truncateText(text: string, maxWidth: number, measure: TextMeasurer): string {
  if (maxWidth <= 0) return "";
  if (measure(text) <= maxWidth) return text;
  const ellipsis = "…";
  const ellipsisW = measure(ellipsis);
  if (ellipsisW >= maxWidth) return "";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(text.slice(0, mid)) + ellipsisW <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return text.slice(0, lo).trimEnd() + ellipsis;
}

/**
 * Wraps a label onto at most `maxLines` lines so full Student names stay readable without awkward
 * mid-surname truncation. Falls back to character-level breaking only if a single word exceeds
 * `maxWidth`, and ellipsizes the last line if text still overflows.
 */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  measure: TextMeasurer,
  maxLines = 2,
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [""];
  if (measure(trimmed) <= maxWidth || maxLines <= 1) {
    return [truncateText(trimmed, maxWidth, measure)];
  }

  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].filter(Boolean).join(" ");
      lines.push(truncateText(rest, maxWidth, measure));
      return lines;
    }

    if (current) {
      lines.push(current);
      current = word;
      if (measure(current) > maxWidth) {
        // Single word wider than column: let next iteration or final line clamp it cleanly.
        if (lines.length === maxLines - 1) {
          const rest = words.slice(i).join(" ");
          lines.push(truncateText(rest, maxWidth, measure));
          return lines;
        }
      }
    } else {
      // Very first word itself overflows maxWidth: split word across lines.
      let cut = 1;
      while (cut < word.length && measure(word.slice(0, cut + 1)) <= maxWidth) {
        cut += 1;
      }
      lines.push(word.slice(0, cut));
      const remainder = word.slice(cut);
      const nextWords = [remainder, ...words.slice(i + 1)].filter(Boolean).join(" ");
      if (lines.length === maxLines - 1) {
        lines.push(truncateText(nextWords, maxWidth, measure));
        return lines;
      }
      current = remainder;
    }
  }

  if (current) {
    lines.push(truncateText(current, maxWidth, measure));
  }
  return lines.slice(0, maxLines);
}

/** Pre-localized, serializer-friendly input for both the PDF and JPEG Attendance Report exporters. */
export type ExportReportInput = {
  matrix: ReportMatrix;
  sections: readonly ReportSection[];
  headed: boolean;
  levels: Levels;
  overallAverage: number | null;
  /** Each Roll call column's rate, as the footer shows it. */
  rollCallRates: Readonly<Record<number, number | null>>;
  period: Period;
  /** Active filter badges shown in the report header (e.g. Group, Roll call title, Sort order). */
  filterParts: readonly string[];
  groupName: string | null;
  titleName: string | null;
  labels: {
    title: string;
    periodRange: string;
    rollCallCount: string;
    studentCol: string;
    rateCol: string;
    averageRow: string;
    inactiveBadge: string;
    noGroup: string;
    untitled: string;
    exportedAt: string;
    pageOf: (page: number, total: number) => string;
    formatDayHeader: (isoDay: string) => string;
    formatPercent: (value: number) => string;
    formatNumber: (value: number) => string;
  };
};

export type ExportGroupRow = {
  kind: "group";
  groupId: number | null;
  name: string;
  color: Rgb | null;
  countLabel: string;
  average: number | null;
  averageBand: Band | null;
  averageLabel: string;
  height: number;
};

export type ExportStudentRow = {
  kind: "student";
  studentId: number;
  rowNumLabel: string;
  nameLines: string[];
  isActive: boolean;
  /** When true, the Inactive pill sits on a second line below the first name line. */
  inactiveOnOwnLine: boolean;
  rate: number | null;
  rateBand: Band | null;
  rateLabel: string;
  height: number;
};

export type ExportRow = ExportGroupRow | ExportStudentRow;

export type RowMetricConfig = {
  groupRowH: number;
  studentRowH: number;
  studentRowH2: number;
  nameInnerW: number;
  inactiveBadgeW: number;
  inactiveGap: number;
};

/** Flattens Group sections into render-ready rows with continuous `1..N` numbering and wrapped names. */
export function buildExportRows(
  input: ExportReportInput,
  metrics: RowMetricConfig,
  measureName: TextMeasurer,
): ExportRow[] {
  const rows: ExportRow[] = [];
  let rowNum = 0;

  for (const section of input.sections) {
    if (input.headed) {
      const avg = section.average;
      rows.push({
        kind: "group",
        groupId: section.group?.id ?? null,
        name: section.group?.name ?? input.labels.noGroup,
        color: section.group ? resolveDotColor(section.group.color) : null,
        countLabel: input.labels.formatNumber(section.students.length),
        average: avg,
        averageBand: avg === null ? null : band(avg, input.levels),
        averageLabel: avg === null ? "—" : input.labels.formatPercent(avg),
        height: metrics.groupRowH,
      });
    }

    for (const student of section.students) {
      rowNum += 1;
      const rate = student.rate?.percent ?? null;
      let nameLines: string[];
      let inactiveOnOwnLine = false;

      if (!student.isActive) {
        const inlineMax = Math.max(24, metrics.nameInnerW - metrics.inactiveBadgeW - metrics.inactiveGap);
        if (measureName(student.name) <= inlineMax) {
          nameLines = [student.name];
        } else {
          nameLines = wrapTextLines(student.name, metrics.nameInnerW, measureName, 2);
          if (nameLines.length === 1) {
            inactiveOnOwnLine = true;
          } else {
            // Re-wrap the second line if badge won't fit beside it, else place inline on line 2.
            const last = nameLines[nameLines.length - 1];
            if (measureName(last) > inlineMax) {
              nameLines[nameLines.length - 1] = truncateText(last, inlineMax, measureName);
            }
          }
        }
      } else {
        nameLines = wrapTextLines(student.name, metrics.nameInnerW, measureName, 2);
      }

      const twoLines = nameLines.length > 1 || inactiveOnOwnLine;
      rows.push({
        kind: "student",
        studentId: student.studentId,
        rowNumLabel: input.labels.formatNumber(rowNum),
        nameLines,
        isActive: student.isActive,
        inactiveOnOwnLine,
        rate,
        rateBand: rate === null ? null : band(rate, input.levels),
        rateLabel: rate === null ? "—" : input.labels.formatPercent(rate),
        height: twoLines ? metrics.studentRowH2 : metrics.studentRowH,
      });
    }
  }

  return rows;
}

export type LegendItemLayout = {
  mark: WeightedMark;
  x: number;
  row: number;
  width: number;
};

export type LegendLayout = {
  items: LegendItemLayout[];
  rowCount: number;
  height: number;
};

/** Wraps the colour-coded mark legend items cleanly into rows within `maxWidth`. */
export function layoutLegend(
  marks: readonly WeightedMark[],
  maxWidth: number,
  measureLabel: TextMeasurer,
  opts: { swatchSize: number; swatchGap: number; itemGap: number; rowHeight: number },
): LegendLayout {
  if (marks.length === 0) return { items: [], rowCount: 0, height: 0 };

  const items: LegendItemLayout[] = [];
  let x = 0;
  let row = 0;

  for (const mark of marks) {
    const width = opts.swatchSize + opts.swatchGap + measureLabel(mark.name);
    if (x > 0 && x + width > maxWidth) {
      row += 1;
      x = 0;
    }
    items.push({ mark, x, row, width });
    x += width + opts.itemGap;
  }

  const rowCount = row + 1;
  return { items, rowCount, height: rowCount * opts.rowHeight };
}

export type ColumnSlice = {
  days: MatrixDayGroup[];
  rollCalls: MatrixRollCall[];
};

/**
 * Slices Roll call columns horizontally so each page fits at most `maxColsPerPage` columns.
 * Keeps a facility-local day's Roll calls together on the same page whenever that whole day fits
 * on one page; only splits an individual day if that single day exceeds `maxColsPerPage`.
 */
export function sliceColumnsByDay(
  days: readonly MatrixDayGroup[],
  maxColsPerPage: number,
): ColumnSlice[] {
  const limit = Math.max(1, Math.floor(maxColsPerPage));
  if (days.length === 0) return [];

  const slices: ColumnSlice[] = [];
  let currentDays: MatrixDayGroup[] = [];
  let currentRollCalls: MatrixRollCall[] = [];

  const flush = () => {
    if (currentRollCalls.length === 0) return;
    slices.push({ days: currentDays, rollCalls: currentRollCalls });
    currentDays = [];
    currentRollCalls = [];
  };

  for (const day of days) {
    const count = day.rollCalls.length;
    if (count === 0) continue;

    if (currentRollCalls.length + count <= limit) {
      currentDays.push(day);
      currentRollCalls.push(...day.rollCalls);
      continue;
    }

    if (count <= limit) {
      flush();
      currentDays.push(day);
      currentRollCalls.push(...day.rollCalls);
      continue;
    }

    // Extreme case: one single day has more Roll calls than fit on a whole page.
    flush();
    for (let i = 0; i < count; i += limit) {
      const chunk = day.rollCalls.slice(i, i + limit);
      slices.push({
        days: [{ day: day.day, rollCalls: chunk }],
        rollCalls: chunk,
      });
    }
  }

  flush();
  return slices;
}

export type RowSlice = {
  rows: ExportRow[];
  showAverageRow: boolean;
  bodyHeight: number;
};

/**
 * Slices rows vertically across pages while:
 * - Keeping Group sections flowing continuously (no forced page break per Group),
 * - Preventing orphaned Group headings (nudges a Group heading to the next page unless at least
 *   `min(2, studentsInGroup)` student rows fit beneath it),
 * - Placing the bottom Average row once at the very end of the final vertical slice.
 */
export function sliceRowsPreventOrphans(
  rows: readonly ExportRow[],
  opts: { firstBandBodyH: number; otherBandBodyH: number; avgRowH: number },
): RowSlice[] {
  if (rows.length === 0) return [];

  const slices: RowSlice[] = [];
  let current: ExportRow[] = [];
  let usedH = 0;

  const capacityFor = (sliceIndex: number) =>
    sliceIndex === 0 ? opts.firstBandBodyH : opts.otherBandBodyH;

  const flush = () => {
    if (current.length === 0) return;
    slices.push({ rows: current, showAverageRow: false, bodyHeight: usedH });
    current = [];
    usedH = 0;
  };

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const cap = capacityFor(slices.length);

    if (row.kind === "group") {
      // Count consecutive students under this Group heading and measure min(2, count) of them.
      let neededWithHeading = row.height;
      let studentCount = 0;
      for (let j = i + 1; j < rows.length && rows[j].kind === "student"; j += 1) {
        studentCount += 1;
        if (studentCount <= 2) {
          neededWithHeading += rows[j].height;
        }
      }
      if (current.length > 0 && usedH + neededWithHeading > cap) {
        flush();
      }
      current.push(row);
      usedH += row.height;
      continue;
    }

    if (current.length > 0 && usedH + row.height > cap) {
      flush();
    }
    current.push(row);
    usedH += row.height;
  }

  // Fit the bottom Average row onto the last slice if room remains; otherwise pull the last
  // student row (if there are >=2 rows on the last slice) onto a new final slice so the Average
  // row doesn't sit completely detached when avoidable.
  if (current.length > 0) {
    const lastCap = capacityFor(slices.length);
    if (usedH + opts.avgRowH <= lastCap) {
      slices.push({ rows: current, showAverageRow: true, bodyHeight: usedH });
    } else if (current.length >= 2 && current[current.length - 1].kind === "student") {
      const moved = current.pop()!;
      const prevH = usedH - moved.height;
      slices.push({ rows: current, showAverageRow: false, bodyHeight: prevH });
      slices.push({ rows: [moved], showAverageRow: true, bodyHeight: moved.height });
    } else {
      slices.push({ rows: current, showAverageRow: false, bodyHeight: usedH });
      slices.push({ rows: [], showAverageRow: true, bodyHeight: 0 });
    }
  }

  return slices;
}

/** Landscape A4 dimensions & visual metrics in PDF points (72 pt = 1 inch). */
export const PDF_METRICS = {
  pageW: 841.89,
  pageH: 595.28,
  marginX: 28,
  marginTop: 26,
  marginBottom: 24,
  footerH: 15,
  footerGap: 8,
  runningHeaderH: 18,
  headerTitleSize: 13.5,
  headerMetaSize: 8.5,
  runningHeaderSize: 8.5,
  legendFontSize: 7.5,
  legendSwatchSize: 11,
  legendSwatchGap: 4,
  legendItemGap: 12,
  legendRowH: 15,
  headerAfterGap: 8,
  numColW: 22,
  nameColW: 138,
  rateColW: 38,
  rcColW: 19.5,
  dateRowH: 16,
  rcHeadH: 68,
  groupRowH: 19,
  studentRowH: 19.5,
  studentRowH2: 27,
  avgRowH: 21,
  cellPadX: 5,
  inactiveBadgePadX: 4,
  inactiveBadgeFontSize: 6.5,
  inactiveGap: 4,
  studentFontSize: 8,
  rateFontSize: 7.5,
  dateFontSize: 7,
  rcTitleFontSize: 7.5,
  markCodeFontSize: 7.5,
  footerRateFontSize: 6.5,
} as const;

export type PdfPagePlan = {
  pageNumber: number;
  totalPages: number;
  rowSliceIndex: number;
  colSliceIndex: number;
  isFirstPage: boolean;
  colSlice: ColumnSlice;
  rowSlice: RowSlice;
  showAverageRow: boolean;
  tableTopY: number;
  tableWidth: number;
};

export type PdfLayoutPlan = {
  pinnedW: number;
  usableW: number;
  firstPageHeaderH: number;
  filterLines: string[];
  legend: LegendLayout;
  pages: PdfPagePlan[];
  colSliceCount: number;
  rowSliceCount: number;
};

/**
 * Computes the complete multi-page Landscape A4 PDF plan in **across-then-down** page order:
 * - Page 1 gets the full header, active filter summary, and colour-coded mark legend.
 * - Pages 2+ get a compact running header (`<title> · <period>`) so more student rows fit.
 * - All horizontal slices in the first vertical band share the same students so pages line up
 *   row-for-row when laid side-by-side in a meeting.
 */
export function paginatePdfReport(
  input: ExportReportInput,
  measurers: {
    regular: (text: string, size: number) => number;
    bold: (text: string, size: number) => number;
  },
): PdfLayoutPlan {
  const m = PDF_METRICS;
  const usableW = m.pageW - m.marginX * 2;
  const pinnedW = m.numColW + m.nameColW + m.rateColW;
  const maxColsPerPage = Math.max(1, Math.floor((usableW - pinnedW) / m.rcColW));

  const filterSummaryText = [
    input.labels.periodRange,
    ...input.filterParts,
    input.labels.rollCallCount,
  ].join("  ·  ");

  const filterLines = wrapTextLines(
    filterSummaryText,
    usableW,
    (s) => measurers.regular(s, m.headerMetaSize),
    3,
  );

  const legend = layoutLegend(
    input.matrix.marks,
    usableW,
    (s) => measurers.regular(s, m.legendFontSize),
    {
      swatchSize: m.legendSwatchSize,
      swatchGap: m.legendSwatchGap,
      itemGap: m.legendItemGap,
      rowHeight: m.legendRowH,
    },
  );

  const titleBlockH = 18;
  const filterBlockH = filterLines.length * 12;
  const legendBlockH = legend.height > 0 ? 5 + legend.height : 0;
  const firstPageHeaderH = titleBlockH + filterBlockH + legendBlockH + m.headerAfterGap;

  const tableHeadH = m.dateRowH + m.rcHeadH;
  const footerReserve = m.footerGap + m.footerH;
  const usableH = m.pageH - m.marginTop - m.marginBottom - footerReserve;

  const firstBandBodyH = Math.max(m.studentRowH2 * 2, usableH - firstPageHeaderH - tableHeadH);
  const otherBandBodyH = Math.max(m.studentRowH2 * 2, usableH - m.runningHeaderH - tableHeadH);

  const inactiveBadgeW =
    measurers.bold(input.labels.inactiveBadge, m.inactiveBadgeFontSize) + m.inactiveBadgePadX * 2;
  const rows = buildExportRows(
    input,
    {
      groupRowH: m.groupRowH,
      studentRowH: m.studentRowH,
      studentRowH2: m.studentRowH2,
      nameInnerW: m.nameColW - m.cellPadX * 2,
      inactiveBadgeW,
      inactiveGap: m.inactiveGap,
    },
    (s) => measurers.regular(s, m.studentFontSize),
  );

  const colSlices = sliceColumnsByDay(input.matrix.days, maxColsPerPage);
  const rowSlices = sliceRowsPreventOrphans(rows, {
    firstBandBodyH,
    otherBandBodyH,
    avgRowH: m.avgRowH,
  });

  const totalPages = rowSlices.length * colSlices.length;
  const pages: PdfPagePlan[] = [];
  let pageNumber = 0;

  // Across-then-down (Q18): all date slices for one batch of students sit on consecutive pages.
  for (let rowSliceIndex = 0; rowSliceIndex < rowSlices.length; rowSliceIndex += 1) {
    const rowSlice = rowSlices[rowSliceIndex];
    for (let colSliceIndex = 0; colSliceIndex < colSlices.length; colSliceIndex += 1) {
      pageNumber += 1;
      const colSlice = colSlices[colSliceIndex];
      const isFirstPage = pageNumber === 1;
      const headerH = isFirstPage ? firstPageHeaderH : m.runningHeaderH;
      pages.push({
        pageNumber,
        totalPages,
        rowSliceIndex,
        colSliceIndex,
        isFirstPage,
        colSlice,
        rowSlice,
        showAverageRow: rowSlice.showAverageRow,
        tableTopY: m.marginTop + headerH,
        tableWidth: pinnedW + colSlice.rollCalls.length * m.rcColW,
      });
    }
  }

  return {
    pinnedW,
    usableW,
    firstPageHeaderH,
    filterLines,
    legend,
    pages,
    colSliceCount: colSlices.length,
    rowSliceCount: rowSlices.length,
  };
}

/** Logical CSS-pixel metrics for the single-image JPEG export. */
export const JPEG_METRICS = {
  padX: 28,
  padTop: 26,
  padBottom: 22,
  titleFontSize: 20,
  metaFontSize: 12.5,
  legendFontSize: 11.5,
  legendSwatchSize: 18,
  legendSwatchGap: 6,
  legendItemGap: 16,
  legendRowH: 24,
  headerAfterGap: 12,
  numColW: 32,
  nameColW: 210,
  rateColW: 60,
  rcColW: 34,
  dateRowH: 26,
  rcHeadH: 108,
  groupRowH: 30,
  studentRowH: 34,
  studentRowH2: 46,
  avgRowH: 36,
  cellPadX: 10,
  inactiveBadgePadX: 6,
  inactiveBadgeFontSize: 10,
  inactiveGap: 6,
  studentFontSize: 13,
  rateFontSize: 11.5,
  dateFontSize: 11,
  rcTitleFontSize: 11.5,
  markCodeFontSize: 11.5,
  footerRateFontSize: 10,
  footerGap: 12,
  footerH: 18,
  minCanvasWidth: 680,
} as const;

export type CanvasLimits = {
  maxDimension: number;
  maxPixels: number;
  preferredScale?: number;
  minLegibleScale?: number;
};

export const DESKTOP_CANVAS_LIMITS: CanvasLimits = {
  maxDimension: 14_000,
  maxPixels: 64_000_000,
  preferredScale: 2,
  minLegibleScale: 0.75,
};

export const MOBILE_SAFARI_CANVAS_LIMITS: CanvasLimits = {
  maxDimension: 4_096,
  maxPixels: 16_777_216,
  preferredScale: 2,
  minLegibleScale: 0.75,
};

export type ScaleResult =
  | { ok: true; scale: number; pixelWidth: number; pixelHeight: number }
  | { ok: false; reason: "too-large" };

/**
 * Picks the sharpest safe Canvas scale (2× by default, stepping down gracefully for very wide or
 * tall tables) within browser dimension/pixel caps, or signals `"too-large"` when rendering would
 * drop below legible resolution (ADR 0013).
 */
export function computeSafeCanvasScale(
  logicalWidth: number,
  logicalHeight: number,
  limits: CanvasLimits = DESKTOP_CANVAS_LIMITS,
): ScaleResult {
  const preferred = limits.preferredScale ?? 2;
  const minScale = limits.minLegibleScale ?? 0.75;
  const candidates = [preferred, 1.5, 1.25, 1, 0.85, minScale].filter(
    (s, i, arr) => s <= preferred && s >= minScale && arr.indexOf(s) === i,
  );

  for (const scale of candidates) {
    const pixelWidth = Math.ceil(logicalWidth * scale);
    const pixelHeight = Math.ceil(logicalHeight * scale);
    if (
      pixelWidth <= limits.maxDimension &&
      pixelHeight <= limits.maxDimension &&
      pixelWidth * pixelHeight <= limits.maxPixels
    ) {
      return { ok: true, scale, pixelWidth, pixelHeight };
    }
  }

  return { ok: false, reason: "too-large" };
}

export type JpegLayoutPlan = {
  logicalWidth: number;
  logicalHeight: number;
  pinnedW: number;
  tableWidth: number;
  tableTopY: number;
  filterLines: string[];
  legend: LegendLayout;
  rows: ExportRow[];
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
};

export type JpegLayoutResult =
  | { ok: true; plan: JpegLayoutPlan }
  | { ok: false; reason: "too-large" };

export function computeJpegLayout(
  input: ExportReportInput,
  measurers: {
    regular: (text: string, size: number) => number;
    bold: (text: string, size: number) => number;
  },
  limits: CanvasLimits = DESKTOP_CANVAS_LIMITS,
): JpegLayoutResult {
  const m = JPEG_METRICS;
  const pinnedW = m.numColW + m.nameColW + m.rateColW;
  const tableWidth = pinnedW + input.matrix.rollCalls.length * m.rcColW;
  const contentWidth = Math.max(m.minCanvasWidth - m.padX * 2, tableWidth);
  const logicalWidth = contentWidth + m.padX * 2;

  const filterSummaryText = [
    input.labels.periodRange,
    ...input.filterParts,
    input.labels.rollCallCount,
  ].join("  ·  ");

  const filterLines = wrapTextLines(
    filterSummaryText,
    contentWidth,
    (s) => measurers.regular(s, m.metaFontSize),
    3,
  );

  const legend = layoutLegend(
    input.matrix.marks,
    contentWidth,
    (s) => measurers.regular(s, m.legendFontSize),
    {
      swatchSize: m.legendSwatchSize,
      swatchGap: m.legendSwatchGap,
      itemGap: m.legendItemGap,
      rowHeight: m.legendRowH,
    },
  );

  const inactiveBadgeW =
    measurers.bold(input.labels.inactiveBadge, m.inactiveBadgeFontSize) + m.inactiveBadgePadX * 2;
  const rows = buildExportRows(
    input,
    {
      groupRowH: m.groupRowH,
      studentRowH: m.studentRowH,
      studentRowH2: m.studentRowH2,
      nameInnerW: m.nameColW - m.cellPadX * 2,
      inactiveBadgeW,
      inactiveGap: m.inactiveGap,
    },
    (s) => measurers.regular(s, m.studentFontSize),
  );

  const titleBlockH = 28;
  const filterBlockH = filterLines.length * 18;
  const legendBlockH = legend.height > 0 ? 8 + legend.height : 0;
  const headerH = titleBlockH + filterBlockH + legendBlockH + m.headerAfterGap;
  const tableTopY = m.padTop + headerH;

  const bodyH = rows.reduce((sum, r) => sum + r.height, 0);
  const tableH = m.dateRowH + m.rcHeadH + bodyH + m.avgRowH;
  const logicalHeight = tableTopY + tableH + m.footerGap + m.footerH + m.padBottom;

  const scaleResult = computeSafeCanvasScale(logicalWidth, logicalHeight, limits);
  if (!scaleResult.ok) return scaleResult;

  return {
    ok: true,
    plan: {
      logicalWidth,
      logicalHeight,
      pinnedW,
      tableWidth,
      tableTopY,
      filterLines,
      legend,
      rows,
      scale: scaleResult.scale,
      pixelWidth: scaleResult.pixelWidth,
      pixelHeight: scaleResult.pixelHeight,
    },
  };
}
