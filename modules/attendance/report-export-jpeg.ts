// Client-side Canvas 2D JPEG renderer for the Attendance Report Table view (ADR 0013).
// Renders one complete, uncropped, high-resolution light-mode image using the shared layout model.
import { band } from "./rate";
import { isPinnedMark } from "./marking";
import {
  computeJpegLayout,
  computeMarkColors,
  DESKTOP_CANVAS_LIMITS,
  EXPORT_PALETTE,
  JPEG_METRICS,
  MOBILE_SAFARI_CANVAS_LIMITS,
  rgbToCss,
  truncateText,
  type CanvasLimits,
  type ExportReportInput,
  type JpegLayoutPlan,
  type Rgb,
} from "./report-export-model";

export type JpegExportResult =
  | { ok: true; blob: Blob }
  | { ok: false; reason: "too-large" | "render-failed" };

const FONT_STACK = '"Nunito Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

function detectCanvasLimits(): CanvasLimits {
  if (typeof navigator === "undefined") return DESKTOP_CANVAS_LIMITS;
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIOS ? MOBILE_SAFARI_CANVAS_LIMITS : DESKTOP_CANVAS_LIMITS;
}

function setFont(ctx: CanvasRenderingContext2D, weight: 400 | 600 | 700, size: number) {
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: Rgb,
) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.fillStyle = rgbToCss(color);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  ctx.fill();
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: Rgb,
) {
  ctx.strokeStyle = rgbToCss(color);
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawMarkGlyph(
  ctx: CanvasRenderingContext2D,
  mark: { key: string | null; code: string },
  centerX: number,
  centerY: number,
  boxSize: number,
  fg: Rgb,
  codeFontSize: number,
) {
  if (isPinnedMark({ key: mark.key as "present" | "absent" | "excused" | null })) {
    ctx.save();
    ctx.strokeStyle = rgbToCss(fg);
    ctx.lineWidth = Math.max(1.8, boxSize * 0.11);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (mark.key === "present") {
      const s = boxSize * 0.52;
      ctx.moveTo(centerX - s * 0.42, centerY + s * 0.04);
      ctx.lineTo(centerX - s * 0.1, centerY + s * 0.36);
      ctx.lineTo(centerX + s * 0.44, centerY - s * 0.32);
    } else {
      const s = boxSize * 0.44;
      ctx.moveTo(centerX - s * 0.42, centerY - s * 0.42);
      ctx.lineTo(centerX + s * 0.42, centerY + s * 0.42);
      ctx.moveTo(centerX + s * 0.42, centerY - s * 0.42);
      ctx.lineTo(centerX - s * 0.42, centerY + s * 0.42);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.fillStyle = rgbToCss(fg);
  setFont(ctx, 700, codeFontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(mark.code, centerX, centerY + 0.5);
}

function drawRatePill(
  ctx: CanvasRenderingContext2D,
  label: string,
  rateBand: "green" | "yellow" | "red" | null,
  colX: number,
  colW: number,
  rowTop: number,
  rowH: number,
  fontSize: number,
) {
  const centerX = colX + colW / 2;
  const centerY = rowTop + rowH / 2;
  setFont(ctx, 600, fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (rateBand === null) {
    ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
    ctx.fillText(label, centerX, centerY + 0.5);
    return;
  }

  const palette = EXPORT_PALETTE.bands[rateBand];
  const pillW = Math.min(colW - 10, 46);
  const pillH = Math.min(rowH - 8, 22);
  fillRoundedRect(ctx, centerX - pillW / 2, centerY - pillH / 2, pillW, pillH, pillH / 2, palette.bg);
  ctx.fillStyle = rgbToCss(palette.fg);
  ctx.fillText(label, centerX, centerY + 0.5);
}

function paintReportToCanvas(
  ctx: CanvasRenderingContext2D,
  plan: JpegLayoutPlan,
  input: ExportReportInput,
) {
  const m = JPEG_METRICS;
  const x0 = m.padX;
  const nameX = x0 + m.numColW;
  const rateX = nameX + m.nameColW;
  const rcStartX = rateX + m.rateColW;
  const tableRight = x0 + plan.tableWidth;
  const tableTop = plan.tableTopY;
  const headBottom = tableTop + m.dateRowH + m.rcHeadH;

  // Solid white canvas background.
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.surface);
  ctx.fillRect(0, 0, plan.logicalWidth, plan.logicalHeight);

  // --- Header: Title, period/filter summary, mark legend ---
  let cursorY = m.padTop;
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.inkStrong);
  setFont(ctx, 700, m.titleFontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(input.labels.title, x0, cursorY);
  cursorY += 28;

  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
  setFont(ctx, 400, m.metaFontSize);
  for (const line of plan.filterLines) {
    ctx.fillText(line, x0, cursorY);
    cursorY += 18;
  }

  if (plan.legend.items.length > 0) {
    cursorY += 8;
    for (const item of plan.legend.items) {
      const ix = x0 + item.x;
      const iy = cursorY + item.row * m.legendRowH;
      const colors = computeMarkColors(item.mark.color);
      fillRoundedRect(ctx, ix, iy, m.legendSwatchSize, m.legendSwatchSize, 5, colors.bg);
      drawMarkGlyph(
        ctx,
        item.mark,
        ix + m.legendSwatchSize / 2,
        iy + m.legendSwatchSize / 2,
        m.legendSwatchSize,
        colors.fg,
        10.5,
      );
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
      setFont(ctx, 400, m.legendFontSize);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(item.mark.name, ix + m.legendSwatchSize + m.legendSwatchGap, iy + m.legendSwatchSize / 2 + 0.5);
    }
  }

  // --- Table header ---
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.surface);
  ctx.fillRect(x0, tableTop, plan.pinnedW, m.dateRowH + m.rcHeadH);
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.ground);
  ctx.fillRect(rcStartX, tableTop, plan.tableWidth - plan.pinnedW, m.dateRowH);
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.surface);
  ctx.fillRect(rcStartX, tableTop + m.dateRowH, plan.tableWidth - plan.pinnedW, m.rcHeadH);

  setFont(ctx, 700, 12);
  ctx.textBaseline = "bottom";
  ctx.textAlign = "left";
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
  ctx.fillText("#", x0 + m.cellPadX, headBottom - 8);
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
  ctx.fillText(input.labels.studentCol, nameX + m.cellPadX, headBottom - 8);
  ctx.textAlign = "center";
  ctx.fillText(input.labels.rateCol, rateX + m.rateColW / 2, headBottom - 8);

  let dayX = rcStartX;
  for (let dayIdx = 0; dayIdx < input.matrix.days.length; dayIdx += 1) {
    const day = input.matrix.days[dayIdx];
    const dayW = day.rollCalls.length * m.rcColW;

    setFont(ctx, 700, m.dateFontSize);
    ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const dayLabel = truncateText(input.labels.formatDayHeader(day.day), dayW - 4, (s) => ctx.measureText(s).width);
    ctx.fillText(dayLabel, dayX + dayW / 2, tableTop + m.dateRowH / 2 + 0.5);

    if (dayIdx > 0) {
      drawLine(ctx, dayX, tableTop, dayX, headBottom, 1.5, EXPORT_PALETTE.gridStrong);
    }

    for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
      const rc = day.rollCalls[rcIdx];
      const colX = dayX + rcIdx * m.rcColW;
      if (rcIdx > 0) {
        drawLine(ctx, colX, tableTop + m.dateRowH, colX, headBottom, 1, EXPORT_PALETTE.grid);
      }

      setFont(ctx, 600, m.rcTitleFontSize);
      const rawTitle = rc.title ?? input.labels.untitled;
      const fittedTitle = truncateText(rawTitle, m.rcHeadH - 16, (s) => ctx.measureText(s).width);

      ctx.save();
      ctx.translate(colX + m.rcColW / 2, headBottom - 8);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.ink);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(fittedTitle, 0, 0);
      ctx.restore();
    }

    dayX += dayW;
  }

  drawLine(ctx, rcStartX, tableTop + m.dateRowH, tableRight, tableTop + m.dateRowH, 1, EXPORT_PALETTE.grid);
  drawLine(ctx, x0, headBottom, tableRight, headBottom, 1.5, EXPORT_PALETTE.gridStrong);

  // --- Body rows ---
  const markById = new Map(input.matrix.marks.map((mark) => [mark.id, mark]));
  let rowY = headBottom;

  for (const row of plan.rows) {
    const rowTop = rowY;
    const rowBottom = rowTop + row.height;

    if (row.kind === "group") {
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.ground);
      ctx.fillRect(x0, rowTop, plan.tableWidth, row.height);

      let tx = x0 + m.cellPadX;
      if (row.color) {
        ctx.fillStyle = rgbToCss(row.color);
        ctx.beginPath();
        ctx.arc(tx + 5, rowTop + row.height / 2, 4.5, 0, Math.PI * 2);
        ctx.fill();
        tx += 15;
      }

      setFont(ctx, 700, 12);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const maxGroupW = m.numColW + m.nameColW - (tx - x0) - 34;
      const groupName = truncateText(row.name, maxGroupW, (s) => ctx.measureText(s).width);
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
      ctx.fillText(groupName, tx, rowTop + row.height / 2 + 0.5);
      const groupW = ctx.measureText(groupName).width;

      setFont(ctx, 400, 12);
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
      ctx.fillText(row.countLabel, tx + groupW + 7, rowTop + row.height / 2 + 0.5);

      drawRatePill(ctx, row.averageLabel, row.averageBand, rateX, m.rateColW, rowTop, row.height, m.rateFontSize);
      drawLine(ctx, x0, rowBottom, tableRight, rowBottom, 1, EXPORT_PALETTE.grid);
      rowY = rowBottom;
      continue;
    }

    // Student row
    ctx.fillStyle = rgbToCss(EXPORT_PALETTE.surface);
    ctx.fillRect(x0, rowTop, plan.pinnedW, row.height);

    setFont(ctx, 400, 11.5);
    ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(row.rowNumLabel, x0 + m.cellPadX, rowTop + row.height / 2 + 0.5);

    setFont(ctx, 700, m.inactiveBadgeFontSize);
    const badgeW = ctx.measureText(input.labels.inactiveBadge).width + m.inactiveBadgePadX * 2;
    const badgeH = 17;

    const drawInactivePill = (bx: number, cy: number) => {
      fillRoundedRect(ctx, bx, cy - badgeH / 2, badgeW, badgeH, badgeH / 2, EXPORT_PALETTE.sunken);
      setFont(ctx, 700, m.inactiveBadgeFontSize);
      ctx.fillStyle = rgbToCss(EXPORT_PALETTE.mute);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(input.labels.inactiveBadge, bx + badgeW / 2, cy + 0.5);
    };

    setFont(ctx, 400, m.studentFontSize);
    ctx.fillStyle = rgbToCss(EXPORT_PALETTE.ink);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    if (row.nameLines.length === 1 && !row.inactiveOnOwnLine) {
      const cy = rowTop + row.height / 2;
      ctx.fillText(row.nameLines[0], nameX + m.cellPadX, cy + 0.5);
      if (!row.isActive) {
        const w = ctx.measureText(row.nameLines[0]).width;
        drawInactivePill(nameX + m.cellPadX + w + m.inactiveGap, cy);
      }
    } else {
      const lineStep = 17;
      const line1Y = rowTop + row.height / 2 - lineStep / 2;
      const line2Y = rowTop + row.height / 2 + lineStep / 2;
      ctx.fillText(row.nameLines[0], nameX + m.cellPadX, line1Y + 0.5);
      if (row.nameLines.length > 1) {
        ctx.fillText(row.nameLines[1], nameX + m.cellPadX, line2Y + 0.5);
        if (!row.isActive) {
          const w = ctx.measureText(row.nameLines[1]).width;
          drawInactivePill(nameX + m.cellPadX + w + m.inactiveGap, line2Y);
        }
      } else if (!row.isActive && row.inactiveOnOwnLine) {
        drawInactivePill(nameX + m.cellPadX, line2Y);
      }
    }

    drawRatePill(ctx, row.rateLabel, row.rateBand, rateX, m.rateColW, rowTop, row.height, m.rateFontSize);

    const studentCells = input.matrix.cells[row.studentId];
    let colX = rcStartX;
    for (let dayIdx = 0; dayIdx < input.matrix.days.length; dayIdx += 1) {
      const day = input.matrix.days[dayIdx];
      for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
        const rc = day.rollCalls[rcIdx];
        const inRollCall = studentCells !== undefined && rc.id in studentCells;
        const markId = inRollCall ? studentCells[rc.id] : undefined;
        const mark = markId !== undefined && markId !== null ? markById.get(markId) : undefined;

        if (mark) {
          const colors = computeMarkColors(mark.color);
          ctx.fillStyle = rgbToCss(colors.bg);
          ctx.fillRect(colX, rowTop, m.rcColW, row.height);
          drawMarkGlyph(
            ctx,
            mark,
            colX + m.rcColW / 2,
            rowTop + row.height / 2,
            Math.min(m.rcColW, row.height),
            colors.fg,
            m.markCodeFontSize,
          );
        } else if (inRollCall) {
          ctx.fillStyle = rgbToCss(EXPORT_PALETTE.surface);
          ctx.fillRect(colX, rowTop, m.rcColW, row.height);
          setFont(ctx, 400, 12);
          ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("—", colX + m.rcColW / 2, rowTop + row.height / 2 + 0.5);
        } else {
          ctx.fillStyle = rgbToCss(EXPORT_PALETTE.notInRollCall);
          ctx.fillRect(colX, rowTop, m.rcColW, row.height);
        }

        if (rcIdx === 0 && dayIdx > 0) {
          drawLine(ctx, colX, rowTop, colX, rowBottom, 1.5, EXPORT_PALETTE.gridStrong);
        } else if (rcIdx > 0) {
          drawLine(ctx, colX, rowTop, colX, rowBottom, 1, EXPORT_PALETTE.grid);
        }

        colX += m.rcColW;
      }
    }

    drawLine(ctx, x0, rowBottom, tableRight, rowBottom, 1, EXPORT_PALETTE.grid);
    rowY = rowBottom;
  }

  // --- Bottom Average row ---
  const avgTop = rowY;
  const avgBottom = avgTop + m.avgRowH;
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.ground);
  ctx.fillRect(x0, avgTop, plan.tableWidth, m.avgRowH);
  drawLine(ctx, x0, avgTop, tableRight, avgTop, 2, EXPORT_PALETTE.gridStrong);

  setFont(ctx, 700, 12);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
  ctx.fillText("#", x0 + m.cellPadX, avgTop + m.avgRowH / 2 + 0.5);
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.inkStrong);
  ctx.fillText(input.labels.averageRow, nameX + m.cellPadX, avgTop + m.avgRowH / 2 + 0.5);

  const overallBand = input.overallAverage === null ? null : band(input.overallAverage, input.levels);
  const overallLabel = input.overallAverage === null ? "—" : input.labels.formatPercent(input.overallAverage);
  drawRatePill(ctx, overallLabel, overallBand, rateX, m.rateColW, avgTop, m.avgRowH, m.rateFontSize);

  let colX = rcStartX;
  for (let dayIdx = 0; dayIdx < input.matrix.days.length; dayIdx += 1) {
    const day = input.matrix.days[dayIdx];
    for (let rcIdx = 0; rcIdx < day.rollCalls.length; rcIdx += 1) {
      const rc = day.rollCalls[rcIdx];
      const rate = input.rollCallRates[rc.id] ?? null;
      const color = rate === null ? EXPORT_PALETTE.faint : EXPORT_PALETTE.bands[band(rate, input.levels)].fg;
      const label = rate === null ? "—" : input.labels.formatPercent(rate);
      setFont(ctx, 600, m.footerRateFontSize);
      ctx.fillStyle = rgbToCss(color);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, colX + m.rcColW / 2, avgTop + m.avgRowH / 2 + 0.5);

      if (rcIdx === 0 && dayIdx > 0) {
        drawLine(ctx, colX, avgTop, colX, avgBottom, 1.5, EXPORT_PALETTE.gridStrong);
      } else if (rcIdx > 0) {
        drawLine(ctx, colX, avgTop, colX, avgBottom, 1, EXPORT_PALETTE.grid);
      }
      colX += m.rcColW;
    }
  }

  // Vertical divider between Rate and Roll calls + outer table frame.
  drawLine(ctx, rcStartX, tableTop, rcStartX, avgBottom, 1.5, EXPORT_PALETTE.gridStrong);
  ctx.strokeStyle = rgbToCss(EXPORT_PALETTE.gridStrong);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0, tableTop, plan.tableWidth, avgBottom - tableTop);

  // --- Footer timestamp ---
  setFont(ctx, 400, 11.5);
  ctx.fillStyle = rgbToCss(EXPORT_PALETTE.faint);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(input.labels.exportedAt, x0, avgBottom + m.footerGap);
}

/** Renders the full, uncropped Attendance Report Table to a high-resolution JPEG Blob. */
export async function exportReportJpegBlob(input: ExportReportInput): Promise<JpegExportResult> {
  if (typeof document === "undefined") {
    return { ok: false, reason: "render-failed" };
  }

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system font if font loading fails.
    }
  }

  const probe = document.createElement("canvas");
  const probeCtx = probe.getContext("2d");
  if (!probeCtx) return { ok: false, reason: "render-failed" };

  const layout = computeJpegLayout(
    input,
    {
      regular: (text, size) => {
        setFont(probeCtx, 400, size);
        return probeCtx.measureText(text).width;
      },
      bold: (text, size) => {
        setFont(probeCtx, 700, size);
        return probeCtx.measureText(text).width;
      },
    },
    detectCanvasLimits(),
  );

  if (!layout.ok) return layout;

  const { plan } = layout;
  const canvas = document.createElement("canvas");
  canvas.width = plan.pixelWidth;
  canvas.height = plan.pixelHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, reason: "render-failed" };

  ctx.scale(plan.scale, plan.scale);
  paintReportToCanvas(ctx, plan, input);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), "image/jpeg", 0.92);
  });

  // Free backing store promptly on memory-constrained mobile devices.
  canvas.width = 0;
  canvas.height = 0;

  if (!blob) return { ok: false, reason: "render-failed" };
  return { ok: true, blob };
}
