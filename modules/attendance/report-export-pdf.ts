// Client- and test-safe vector PDF renderer for the Attendance Report Table view (ADR 0013).
// Renders multi-page Landscape A4 with embedded Nunito Sans Unicode fonts (en / de / tr),
// repeated Student/Rate columns and Date/Roll-call headers, vector mark icons, and Rate pills.
import fontkit from "@pdf-lib/fontkit";
import { degrees, LineCapStyle, PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { APP_NAME } from "@/lib/app-name";
import { band } from "./rate";
import { isPinnedMark } from "./marking";
import {
  computeMarkColors,
  EXPORT_PALETTE,
  paginatePdfReport,
  PDF_METRICS,
  truncateText,
  type ExportReportInput,
  type PdfLayoutPlan,
  type PdfPagePlan,
  type Rgb,
} from "./report-export-model";

export type PdfFontBytes = {
  regular: Uint8Array;
  bold: Uint8Array;
};

let cachedFontsPromise: Promise<PdfFontBytes> | null = null;

async function fetchFontBytes(url: string, label: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${label} PDF font (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // TrueType (00 01 00 00) or OpenType ('OTTO') signature check catches HTML rewrites/redirects cleanly.
  const isTrueType = bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00;
  const isOpenType = bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f;
  if (!isTrueType && !isOpenType) {
    throw new Error(`Unexpected response while loading ${label} PDF font (${res.headers.get("content-type") ?? "unknown"})`);
  }
  return bytes;
}

/** Lazily fetches and caches the bundled Nunito Sans Regular & Bold TTF fonts from `/fonts/`. */
export function loadReportPdfFonts(): Promise<PdfFontBytes> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      fetchFontBytes("/fonts/nunito-sans-regular.ttf", "regular"),
      fetchFontBytes("/fonts/nunito-sans-bold.ttf", "bold"),
    ])
      .then(([regular, bold]) => ({ regular, bold }))
      .catch((err) => {
        cachedFontsPromise = null;
        throw err;
      });
  }
  return cachedFontsPromise;
}

function toPdfColor([r, g, b]: Rgb) {
  return rgb(r, g, b);
}

/** Converts a top-down Y coordinate (from top of page) to PDF's bottom-up Y axis. */
function yTop(topY: number): number {
  return PDF_METRICS.pageH - topY;
}

function fillRect(page: PDFPage, x: number, topY: number, w: number, h: number, color: Rgb) {
  page.drawRectangle({
    x,
    y: yTop(topY + h),
    width: w,
    height: h,
    color: toPdfColor(color),
  });
}

function drawRoundedRect(
  page: PDFPage,
  x: number,
  topY: number,
  w: number,
  h: number,
  radius: number,
  color: Rgb,
) {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0.25) {
    fillRect(page, x, topY, w, h, color);
    return;
  }
  const c = toPdfColor(color);
  // Horizontal middle bar + vertical middle bar + 4 corner circles = exact rounded rect in PDF.
  page.drawRectangle({ x: x + r, y: yTop(topY + h), width: w - r * 2, height: h, color: c });
  page.drawRectangle({ x, y: yTop(topY + h - r), width: w, height: h - r * 2, color: c });
  page.drawCircle({ x: x + r, y: yTop(topY + r), size: r, color: c });
  page.drawCircle({ x: x + w - r, y: yTop(topY + r), size: r, color: c });
  page.drawCircle({ x: x + r, y: yTop(topY + h - r), size: r, color: c });
  page.drawCircle({ x: x + w - r, y: yTop(topY + h - r), size: r, color: c });
}

function hLine(page: PDFPage, x1: number, x2: number, topY: number, thickness: number, color: Rgb) {
  const y = yTop(topY);
  page.drawLine({
    start: { x: x1, y },
    end: { x: x2, y },
    thickness,
    color: toPdfColor(color),
  });
}

function vLine(page: PDFPage, x: number, topY1: number, topY2: number, thickness: number, color: Rgb) {
  page.drawLine({
    start: { x, y: yTop(topY1) },
    end: { x, y: yTop(topY2) },
    thickness,
    color: toPdfColor(color),
  });
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  centerX: number,
  centerTopY: number,
  font: PDFFont,
  size: number,
  color: Rgb,
) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: centerX - w / 2,
    y: yTop(centerTopY + size * 0.34),
    size,
    font,
    color: toPdfColor(color),
  });
}

function drawMarkGlyph(
  page: PDFPage,
  mark: { key: string | null; code: string },
  centerX: number,
  centerTopY: number,
  boxSize: number,
  fg: Rgb,
  boldFont: PDFFont,
  codeFontSize: number,
) {
  if (isPinnedMark({ key: mark.key as "present" | "absent" | "excused" | null })) {
    const stroke = toPdfColor(fg);
    const thickness = Math.max(1.1, boxSize * 0.125);
    if (mark.key === "present") {
      const s = boxSize * 0.56;
      const p1 = { x: centerX - s * 0.42, y: yTop(centerTopY + s * 0.04) };
      const p2 = { x: centerX - s * 0.1, y: yTop(centerTopY + s * 0.36) };
      const p3 = { x: centerX + s * 0.44, y: yTop(centerTopY - s * 0.32) };
      page.drawLine({ start: p1, end: p2, thickness, color: stroke, lineCap: LineCapStyle.Round });
      page.drawLine({ start: p2, end: p3, thickness, color: stroke, lineCap: LineCapStyle.Round });
    } else {
      const s = boxSize * 0.48;
      page.drawLine({
        start: { x: centerX - s * 0.42, y: yTop(centerTopY - s * 0.42) },
        end: { x: centerX + s * 0.42, y: yTop(centerTopY + s * 0.42) },
        thickness,
        color: stroke,
        lineCap: LineCapStyle.Round,
      });
      page.drawLine({
        start: { x: centerX + s * 0.42, y: yTop(centerTopY - s * 0.42) },
        end: { x: centerX - s * 0.42, y: yTop(centerTopY + s * 0.42) },
        thickness,
        color: stroke,
        lineCap: LineCapStyle.Round,
      });
    }
    return;
  }

  drawCenteredText(page, mark.code, centerX, centerTopY, boldFont, codeFontSize, fg);
}

function drawRatePill(
  page: PDFPage,
  label: string,
  rateBand: "green" | "yellow" | "red" | null,
  colX: number,
  colW: number,
  rowTopY: number,
  rowH: number,
  font: PDFFont,
  size: number,
) {
  const centerX = colX + colW / 2;
  const centerY = rowTopY + rowH / 2;
  if (rateBand === null) {
    drawCenteredText(page, label, centerX, centerY, font, size, EXPORT_PALETTE.faint);
    return;
  }
  const palette = EXPORT_PALETTE.bands[rateBand];
  const pillW = Math.min(colW - 6, 30);
  const pillH = Math.min(rowH - 5, 13.5);
  drawRoundedRect(page, centerX - pillW / 2, centerY - pillH / 2, pillW, pillH, pillH / 2, palette.bg);
  drawCenteredText(page, label, centerX, centerY, font, size, palette.fg);
}

function drawPageHeader(
  page: PDFPage,
  plan: PdfLayoutPlan,
  pagePlan: PdfPagePlan,
  input: ExportReportInput,
  regular: PDFFont,
  bold: PDFFont,
) {
  const m = PDF_METRICS;
  const x0 = m.marginX;

  if (!pagePlan.isFirstPage) {
    const runningText = `${input.labels.title}  ·  ${input.labels.periodRange}`;
    page.drawText(truncateText(runningText, plan.usableW, (s) => bold.widthOfTextAtSize(s, m.runningHeaderSize)), {
      x: x0,
      y: yTop(m.marginTop + 10),
      size: m.runningHeaderSize,
      font: bold,
      color: toPdfColor(EXPORT_PALETTE.mute),
    });
    return;
  }

  // Page 1 full header: Title + period/filter metadata + mark legend.
  let cursorY = m.marginTop;
  page.drawText(input.labels.title, {
    x: x0,
    y: yTop(cursorY + 12),
    size: m.headerTitleSize,
    font: bold,
    color: toPdfColor(EXPORT_PALETTE.inkStrong),
  });
  cursorY += 18;

  for (const line of plan.filterLines) {
    page.drawText(line, {
      x: x0,
      y: yTop(cursorY + 8.5),
      size: m.headerMetaSize,
      font: regular,
      color: toPdfColor(EXPORT_PALETTE.mute),
    });
    cursorY += 12;
  }

  if (plan.legend.items.length > 0) {
    cursorY += 5;
    for (const item of plan.legend.items) {
      const ix = x0 + item.x;
      const iy = cursorY + item.row * m.legendRowH;
      const colors = computeMarkColors(item.mark.color);
      drawRoundedRect(page, ix, iy, m.legendSwatchSize, m.legendSwatchSize, 2.5, colors.bg);
      drawMarkGlyph(
        page,
        item.mark,
        ix + m.legendSwatchSize / 2,
        iy + m.legendSwatchSize / 2,
        m.legendSwatchSize,
        colors.fg,
        bold,
        6.5,
      );
      page.drawText(item.mark.name, {
        x: ix + m.legendSwatchSize + m.legendSwatchGap,
        y: yTop(iy + m.legendSwatchSize / 2 + m.legendFontSize * 0.34),
        size: m.legendFontSize,
        font: regular,
        color: toPdfColor(EXPORT_PALETTE.mute),
      });
    }
  }
}

function drawPageFooter(
  page: PDFPage,
  pagePlan: PdfPagePlan,
  input: ExportReportInput,
  regular: PDFFont,
) {
  const m = PDF_METRICS;
  const footerTopY = m.pageH - m.marginBottom - m.footerH;
  const baselineY = yTop(footerTopY + 10);
  const size = 7.5;

  hLine(page, m.marginX, m.pageW - m.marginX, footerTopY - 2, 0.5, EXPORT_PALETTE.grid);

  page.drawText(input.labels.exportedAt, {
    x: m.marginX,
    y: baselineY,
    size,
    font: regular,
    color: toPdfColor(EXPORT_PALETTE.faint),
  });

  const pageText = input.labels.pageOf(pagePlan.pageNumber, pagePlan.totalPages);
  const pageTextW = regular.widthOfTextAtSize(pageText, size);
  page.drawText(pageText, {
    x: m.pageW - m.marginX - pageTextW,
    y: baselineY,
    size,
    font: regular,
    color: toPdfColor(EXPORT_PALETTE.mute),
  });
}

function drawTablePage(
  page: PDFPage,
  plan: PdfLayoutPlan,
  pagePlan: PdfPagePlan,
  input: ExportReportInput,
  markById: ReadonlyMap<number, ExportReportInput["matrix"]["marks"][number]>,
  regular: PDFFont,
  bold: PDFFont,
) {
  const m = PDF_METRICS;
  const x0 = m.marginX;
  const tableTop = pagePlan.tableTopY;
  const nameX = x0 + m.numColW;
  const rateX = nameX + m.nameColW;
  const rcStartX = rateX + m.rateColW;
  const tableRight = pagePlan.tableWidth + x0;
  const headBottom = tableTop + m.dateRowH + m.rcHeadH;

  // --- Table header background ---
  fillRect(page, x0, tableTop, plan.pinnedW, m.dateRowH + m.rcHeadH, EXPORT_PALETTE.surface);
  fillRect(page, rcStartX, tableTop, pagePlan.tableWidth - plan.pinnedW, m.dateRowH, EXPORT_PALETTE.ground);
  fillRect(page, rcStartX, tableTop + m.dateRowH, pagePlan.tableWidth - plan.pinnedW, m.rcHeadH, EXPORT_PALETTE.surface);

  // Pinned header labels (#, Student, Rate), bottom-aligned to match ReportMatrix.
  const headLabelY = yTop(headBottom - 6);
  page.drawText("#", {
    x: x0 + m.cellPadX,
    y: headLabelY,
    size: m.studentFontSize,
    font: bold,
    color: toPdfColor(EXPORT_PALETTE.faint),
  });
  page.drawText(input.labels.studentCol, {
    x: nameX + m.cellPadX,
    y: headLabelY,
    size: m.studentFontSize,
    font: bold,
    color: toPdfColor(EXPORT_PALETTE.mute),
  });
  drawCenteredText(
    page,
    input.labels.rateCol,
    rateX + m.rateColW / 2,
    headBottom - 9.5,
    bold,
    m.studentFontSize,
    EXPORT_PALETTE.mute,
  );

  // Day headers & vertical Roll call titles.
  let dayX = rcStartX;
  for (let dayIdx = 0; dayIdx < pagePlan.colSlice.days.length; dayIdx += 1) {
    const day = pagePlan.colSlice.days[dayIdx];
    const dayW = day.rollCalls.length * m.rcColW;
    const dayLabel = truncateText(
      input.labels.formatDayHeader(day.day),
      dayW - 2,
      (s) => bold.widthOfTextAtSize(s, m.dateFontSize),
    );
    drawCenteredText(
      page,
      dayLabel,
      dayX + dayW / 2,
      tableTop + m.dateRowH / 2,
      bold,
      m.dateFontSize,
      EXPORT_PALETTE.mute,
    );

    if (dayIdx > 0) {
      vLine(page, dayX, tableTop, headBottom, 0.85, EXPORT_PALETTE.gridStrong);
    }

    for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
      const rc = day.rollCalls[rcIdx];
      const colX = dayX + rcIdx * m.rcColW;
      if (rcIdx > 0) {
        vLine(page, colX, tableTop + m.dateRowH, headBottom, 0.5, EXPORT_PALETTE.grid);
      }

      const rawTitle = rc.title ?? input.labels.untitled;
      const fittedTitle = truncateText(
        rawTitle,
        m.rcHeadH - 10,
        (s) => bold.widthOfTextAtSize(s, m.rcTitleFontSize),
      );
      // 90° CCW vertical title reading bottom-to-top, horizontally centered in the column.
      page.drawText(fittedTitle, {
        x: colX + m.rcColW / 2 + m.rcTitleFontSize * 0.32,
        y: yTop(headBottom - 5),
        size: m.rcTitleFontSize,
        font: bold,
        color: toPdfColor(EXPORT_PALETTE.ink),
        rotate: degrees(90),
      });
    }

    dayX += dayW;
  }

  hLine(page, rcStartX, tableRight, tableTop + m.dateRowH, 0.5, EXPORT_PALETTE.grid);
  hLine(page, x0, tableRight, headBottom, 0.85, EXPORT_PALETTE.gridStrong);

  // --- Body rows ---
  let cursorY = headBottom;

  for (const row of pagePlan.rowSlice.rows) {
    const rowTop = cursorY;
    const rowBottom = rowTop + row.height;

    if (row.kind === "group") {
      fillRect(page, x0, rowTop, pagePlan.tableWidth, row.height, EXPORT_PALETTE.ground);
      let textX = x0 + m.cellPadX;
      if (row.color) {
        page.drawCircle({
          x: textX + 3.2,
          y: yTop(rowTop + row.height / 2),
          size: 3.2,
          color: toPdfColor(row.color),
        });
        textX += 10;
      }
      const maxGroupNameW = m.numColW + m.nameColW - (textX - x0) - 24;
      const groupName = truncateText(row.name, maxGroupNameW, (s) => bold.widthOfTextAtSize(s, 7.5));
      page.drawText(groupName, {
        x: textX,
        y: yTop(rowTop + row.height / 2 + 7.5 * 0.34),
        size: 7.5,
        font: bold,
        color: toPdfColor(EXPORT_PALETTE.mute),
      });
      const groupNameW = bold.widthOfTextAtSize(groupName, 7.5);
      page.drawText(row.countLabel, {
        x: textX + groupNameW + 5,
        y: yTop(rowTop + row.height / 2 + 7.5 * 0.34),
        size: 7.5,
        font: regular,
        color: toPdfColor(EXPORT_PALETTE.faint),
      });
      drawRatePill(
        page,
        row.averageLabel,
        row.averageBand,
        rateX,
        m.rateColW,
        rowTop,
        row.height,
        bold,
        m.rateFontSize,
      );
      hLine(page, x0, tableRight, rowBottom, 0.5, EXPORT_PALETTE.grid);
      cursorY = rowBottom;
      continue;
    }

    // Student row
    fillRect(page, x0, rowTop, plan.pinnedW, row.height, EXPORT_PALETTE.surface);

    // Row number (#)
    page.drawText(row.rowNumLabel, {
      x: x0 + m.cellPadX,
      y: yTop(rowTop + row.height / 2 + 7 * 0.34),
      size: 7,
      font: regular,
      color: toPdfColor(EXPORT_PALETTE.faint),
    });

    // Student name (1 or 2 lines) + optional Inactive badge
    const badgeW = bold.widthOfTextAtSize(input.labels.inactiveBadge, m.inactiveBadgeFontSize) + m.inactiveBadgePadX * 2;
    const badgeH = 10.5;
    if (row.nameLines.length === 1 && !row.inactiveOnOwnLine) {
      const line = row.nameLines[0];
      const textY = rowTop + row.height / 2;
      page.drawText(line, {
        x: nameX + m.cellPadX,
        y: yTop(textY + m.studentFontSize * 0.34),
        size: m.studentFontSize,
        font: regular,
        color: toPdfColor(EXPORT_PALETTE.ink),
      });
      if (!row.isActive) {
        const bx = nameX + m.cellPadX + regular.widthOfTextAtSize(line, m.studentFontSize) + m.inactiveGap;
        drawRoundedRect(page, bx, textY - badgeH / 2, badgeW, badgeH, badgeH / 2, EXPORT_PALETTE.sunken);
        drawCenteredText(
          page,
          input.labels.inactiveBadge,
          bx + badgeW / 2,
          textY,
          bold,
          m.inactiveBadgeFontSize,
          EXPORT_PALETTE.mute,
        );
      }
    } else {
      const lineStep = 10.5;
      const line1Y = rowTop + row.height / 2 - lineStep / 2;
      const line2Y = rowTop + row.height / 2 + lineStep / 2;
      page.drawText(row.nameLines[0], {
        x: nameX + m.cellPadX,
        y: yTop(line1Y + m.studentFontSize * 0.34),
        size: m.studentFontSize,
        font: regular,
        color: toPdfColor(EXPORT_PALETTE.ink),
      });
      if (row.nameLines.length > 1) {
        const line2 = row.nameLines[1];
        page.drawText(line2, {
          x: nameX + m.cellPadX,
          y: yTop(line2Y + m.studentFontSize * 0.34),
          size: m.studentFontSize,
          font: regular,
          color: toPdfColor(EXPORT_PALETTE.ink),
        });
        if (!row.isActive) {
          const bx = nameX + m.cellPadX + regular.widthOfTextAtSize(line2, m.studentFontSize) + m.inactiveGap;
          drawRoundedRect(page, bx, line2Y - badgeH / 2, badgeW, badgeH, badgeH / 2, EXPORT_PALETTE.sunken);
          drawCenteredText(
            page,
            input.labels.inactiveBadge,
            bx + badgeW / 2,
            line2Y,
            bold,
            m.inactiveBadgeFontSize,
            EXPORT_PALETTE.mute,
          );
        }
      } else if (!row.isActive && row.inactiveOnOwnLine) {
        const bx = nameX + m.cellPadX;
        drawRoundedRect(page, bx, line2Y - badgeH / 2, badgeW, badgeH, badgeH / 2, EXPORT_PALETTE.sunken);
        drawCenteredText(
          page,
          input.labels.inactiveBadge,
          bx + badgeW / 2,
          line2Y,
          bold,
          m.inactiveBadgeFontSize,
          EXPORT_PALETTE.mute,
        );
      }
    }

    // Student Rate pill
    drawRatePill(
      page,
      row.rateLabel,
      row.rateBand,
      rateX,
      m.rateColW,
      rowTop,
      row.height,
      bold,
      m.rateFontSize,
    );

    // Roll call mark cells
    const studentCells = input.matrix.cells[row.studentId];
    let colX = rcStartX;
    for (let dayIdx = 0; dayIdx < pagePlan.colSlice.days.length; dayIdx += 1) {
      const day = pagePlan.colSlice.days[dayIdx];
      for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
        const rc = day.rollCalls[rcIdx];
        const inRollCall = studentCells !== undefined && rc.id in studentCells;
        const markId = inRollCall ? studentCells[rc.id] : undefined;
        const mark = markId !== undefined && markId !== null ? markById.get(markId) : undefined;

        if (mark) {
          const colors = computeMarkColors(mark.color);
          fillRect(page, colX, rowTop, m.rcColW, row.height, colors.bg);
          drawMarkGlyph(
            page,
            mark,
            colX + m.rcColW / 2,
            rowTop + row.height / 2,
            Math.min(m.rcColW, row.height),
            colors.fg,
            bold,
            m.markCodeFontSize,
          );
        } else if (inRollCall) {
          fillRect(page, colX, rowTop, m.rcColW, row.height, EXPORT_PALETTE.surface);
          drawCenteredText(
            page,
            "—",
            colX + m.rcColW / 2,
            rowTop + row.height / 2,
            regular,
            7.5,
            EXPORT_PALETTE.faint,
          );
        } else {
          fillRect(page, colX, rowTop, m.rcColW, row.height, EXPORT_PALETTE.notInRollCall);
        }

        if (rcIdx === 0 && dayIdx > 0) {
          vLine(page, colX, rowTop, rowBottom, 0.85, EXPORT_PALETTE.gridStrong);
        } else if (rcIdx > 0) {
          vLine(page, colX, rowTop, rowBottom, 0.5, EXPORT_PALETTE.grid);
        }

        colX += m.rcColW;
      }
    }

    hLine(page, x0, tableRight, rowBottom, 0.5, EXPORT_PALETTE.grid);
    cursorY = rowBottom;
  }

  // --- Bottom Average row (once, on the final vertical slice) ---
  if (pagePlan.showAverageRow) {
    const avgTop = cursorY;
    const avgBottom = avgTop + m.avgRowH;
    fillRect(page, x0, avgTop, pagePlan.tableWidth, m.avgRowH, EXPORT_PALETTE.ground);
    hLine(page, x0, tableRight, avgTop, 1.15, EXPORT_PALETTE.gridStrong);

    page.drawText("#", {
      x: x0 + m.cellPadX,
      y: yTop(avgTop + m.avgRowH / 2 + 7 * 0.34),
      size: 7,
      font: bold,
      color: toPdfColor(EXPORT_PALETTE.faint),
    });
    page.drawText(input.labels.averageRow, {
      x: nameX + m.cellPadX,
      y: yTop(avgTop + m.avgRowH / 2 + m.studentFontSize * 0.34),
      size: m.studentFontSize,
      font: bold,
      color: toPdfColor(EXPORT_PALETTE.inkStrong),
    });

    const overallBand = input.overallAverage === null ? null : band(input.overallAverage, input.levels);
    const overallLabel = input.overallAverage === null ? "—" : input.labels.formatPercent(input.overallAverage);
    drawRatePill(
      page,
      overallLabel,
      overallBand,
      rateX,
      m.rateColW,
      avgTop,
      m.avgRowH,
      bold,
      m.rateFontSize,
    );

    let colX = rcStartX;
    for (let dayIdx = 0; dayIdx < pagePlan.colSlice.days.length; dayIdx += 1) {
      const day = pagePlan.colSlice.days[dayIdx];
      for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
        const rc = day.rollCalls[rcIdx];
        const rate = input.rollCallRates[rc.id] ?? null;
        const color = rate === null ? EXPORT_PALETTE.faint : EXPORT_PALETTE.bands[band(rate, input.levels)].fg;
        const label = rate === null ? "—" : input.labels.formatPercent(rate);
        drawCenteredText(
          page,
          label,
          colX + m.rcColW / 2,
          avgTop + m.avgRowH / 2,
          bold,
          m.footerRateFontSize,
          color,
        );
        if (rcIdx === 0 && dayIdx > 0) {
          vLine(page, colX, avgTop, avgBottom, 0.85, EXPORT_PALETTE.gridStrong);
        } else if (rcIdx > 0) {
          vLine(page, colX, avgTop, avgBottom, 0.5, EXPORT_PALETTE.grid);
        }
        colX += m.rcColW;
      }
    }

    cursorY = avgBottom;
  }

  const tableBottom = cursorY;

  // Vertical divider between Rate and Roll calls + outer table frame.
  vLine(page, rcStartX, tableTop, tableBottom, 0.85, EXPORT_PALETTE.gridStrong);
  hLine(page, x0, tableRight, tableTop, 0.85, EXPORT_PALETTE.gridStrong);
  hLine(page, x0, tableRight, tableBottom, 0.85, EXPORT_PALETTE.gridStrong);
  vLine(page, x0, tableTop, tableBottom, 0.85, EXPORT_PALETTE.gridStrong);
  vLine(page, tableRight, tableTop, tableBottom, 0.85, EXPORT_PALETTE.gridStrong);
}

/**
 * Generates a vector Landscape A4 PDF document for the Attendance Report Table view.
 * Works identically in browser and Node/Vitest when given the Nunito Sans TTF bytes.
 */
export async function renderReportPdf(
  input: ExportReportInput,
  fonts: PdfFontBytes,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`${input.labels.title} (${input.labels.periodRange})`);
  doc.setCreator(APP_NAME);

  // Full embed (not subsetted) avoids pdf-lib/fontkit glyph-width quirks on Turkish/German chars.
  const regular = await doc.embedFont(fonts.regular);
  const bold = await doc.embedFont(fonts.bold);

  const plan = paginatePdfReport(input, {
    regular: (text, size) => regular.widthOfTextAtSize(text, size),
    bold: (text, size) => bold.widthOfTextAtSize(text, size),
  });

  const markById = new Map(input.matrix.marks.map((mark) => [mark.id, mark]));

  for (const pagePlan of plan.pages) {
    const page = doc.addPage([PDF_METRICS.pageW, PDF_METRICS.pageH]);
    // Solid white page background for crisp rendering in every viewer and printer.
    fillRect(page, 0, 0, PDF_METRICS.pageW, PDF_METRICS.pageH, EXPORT_PALETTE.surface);
    drawPageHeader(page, plan, pagePlan, input, regular, bold);
    drawTablePage(page, plan, pagePlan, input, markById, regular, bold);
    drawPageFooter(page, pagePlan, input, regular);
  }

  return doc.save();
}

/** Convenience entry point for the browser UI: loads cached fonts and produces a PDF Blob. */
export async function exportReportPdfBlob(input: ExportReportInput): Promise<Blob> {
  const fonts = await loadReportPdfFonts();
  const bytes = await renderReportPdf(input, fonts);
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
