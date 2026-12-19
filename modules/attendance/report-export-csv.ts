// Pure, client- and test-safe CSV serializer for the Attendance Report Table, next to the PDF and
// JPEG exporters (ADR 0013): one row per student, one column per saved Roll call.
import type { ExportReportInput } from "./report-export-model";

/** The CSV's own localized labels, beyond those the PDF and JPEG share. */
export type CsvLabels = {
  numberCol: string;
  groupCol: string;
  unmarked: string;
  /** "YYYY-MM-DD" facility-local day -> the facility date format. */
  formatDate: (isoDay: string) => string;
  /** Absolute instant -> facility-local time. */
  formatTime: (iso: string) => string;
};

export type CsvDelimiter = "," | ";";

/**
 * The delimiter Excel expects for the locale: where numbers use a decimal comma ("1,5"), its list
 * separator is a semicolon. `sampleDecimal` is the locale's formatting of 1.5.
 */
export function csvDelimiterFor(sampleDecimal: string): CsvDelimiter {
  return sampleDecimal.includes(",") ? ";" : ",";
}

function cell(value: string, delimiter: CsvDelimiter): string {
  // A leading =, +, - or @ would run as a formula in a spreadsheet, and so would one after a leading tab or CR.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return safe.includes(delimiter) || /["\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * The Report as CSV text: a UTF-8 byte order mark (so Excel shows Turkish characters), a header
 * row, one row per student (number, name, Group when the Report is split into Group sections, each
 * Roll call's mark name, "unmarked" or empty when not in it, and the rate), then the average row.
 * Rows end in CRLF.
 */
export function buildReportCsv(input: ExportReportInput, csv: CsvLabels, delimiter: CsvDelimiter): string {
  const { matrix, labels } = input;
  const percent = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : labels.formatPercent(value);
  const markNames = new Map(matrix.marks.map((m) => [m.id, m.name]));
  const groupCols = input.headed ? 1 : 0;

  const rows: string[][] = [
    [
      csv.numberCol,
      labels.studentCol,
      ...(input.headed ? [csv.groupCol] : []),
      ...matrix.rollCalls.map(
        (rc) => `${csv.formatDate(rc.day)} ${csv.formatTime(rc.startedAt)} ${rc.title ?? labels.untitled}`,
      ),
      labels.rateCol,
    ],
  ];

  let rowNum = 0;
  for (const section of input.sections) {
    for (const student of section.students) {
      rowNum += 1;
      const cells = matrix.cells[student.studentId] ?? {};
      rows.push([
        labels.formatNumber(rowNum),
        student.name,
        ...(input.headed ? [section.group?.name ?? labels.noGroup] : []),
        ...matrix.rollCalls.map((rc) => {
          if (!(rc.id in cells)) return "";
          const markId = cells[rc.id];
          return markId === null ? csv.unmarked : (markNames.get(markId) ?? "");
        }),
        percent(student.rate?.percent),
      ]);
    }
  }

  rows.push([
    labels.averageRow,
    "",
    ...Array.from({ length: groupCols }, () => ""),
    ...matrix.rollCalls.map((rc) => percent(input.rollCallRates[rc.id])),
    percent(input.overallAverage),
  ]);

  return `\uFEFF${rows.map((row) => row.map((v) => cell(v, delimiter)).join(delimiter)).join("\r\n")}`;
}
