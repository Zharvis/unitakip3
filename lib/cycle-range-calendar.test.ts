import { describe, expect, it } from "vitest";
import {
  addMonths,
  createCalendarContext,
  cycleDayCount,
  getCalendarDayState,
  isDayBlocked,
  monthOfDay,
  otherCyclesFor,
  previewCalendarRange,
  rangeOverlapsCycles,
} from "@/lib/cycle-range-calendar";

describe("calendar month & day arithmetic", () => {
  it("extracts and steps calendar months across year boundaries", () => {
    expect(monthOfDay("2026-12-15")).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 3 }, -14)).toEqual({ year: 2025, month: 1 });
  });

  it("counts the days of a range inclusively, across DST", () => {
    expect(cycleDayCount({ firstDay: "2026-12-10", lastDay: "2026-12-10" })).toBe(1);
    // Spans DST transition (March 2026 in Europe/Berlin) without off-by-one drift.
    expect(cycleDayCount({ firstDay: "2026-03-20", lastDay: "2026-04-05" })).toBe(17);
  });

});

describe("range-calendar blocking & span-crossing", () => {
  const nov = { id: 1, firstDay: "2026-11-05", lastDay: "2026-11-20" };
  const single = { id: 2, firstDay: "2026-12-05", lastDay: "2026-12-05" };
  const lateDec = { id: 3, firstDay: "2026-12-15", lastDay: "2026-12-25" };
  const all = [nov, single, lateDec];

  it("filters out only the edited Cycle from blocking Cycles", () => {
    expect(otherCyclesFor(all)).toEqual(all);
    expect(otherCyclesFor(all, 2)).toEqual([nov, lateDec]);
  });

  it("detects inclusive range overlaps while allowing adjacent ranges", () => {
    expect(rangeOverlapsCycles({ firstDay: "2026-11-21", lastDay: "2026-12-04" }, all)).toBe(false);
    expect(rangeOverlapsCycles({ firstDay: "2026-11-20", lastDay: "2026-12-04" }, all)).toBe(true);
    expect(rangeOverlapsCycles({ firstDay: "2026-12-01", lastDay: "2026-12-05" }, all)).toBe(true);
  });

  // While picking an end day from Nov 25, Dec 5 is another Cycle and Dec 6 would cross it.
  const idle = { start: null, end: null };
  const pickingEnd = { start: "2026-11-25", end: null };
  it.each([
    ["2026-12-05", idle, { isOtherCycle: true, isSpanBlocked: false, isDisabled: true }],
    ["2026-12-06", idle, { isOtherCycle: false, isSpanBlocked: false, isDisabled: false }],
    ["2026-12-05", pickingEnd, { isOtherCycle: true, isSpanBlocked: false, isDisabled: true }],
    ["2026-12-06", pickingEnd, { isOtherCycle: false, isSpanBlocked: true, isDisabled: true }],
  ])("blocks %s with the selection %j as %j", (day, selection, blocked) => {
    expect(isDayBlocked(day, selection, all)).toEqual(blocked);
  });

  it("previews the span to a valid hovered day only while an end day is being picked", () => {
    const blocking = otherCyclesFor(all);
    const picking = { start: "2026-11-25", end: null };

    // The start itself, and up to the day before the next Cycle.
    expect(previewCalendarRange(picking, "2026-11-25", blocking)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-11-25" });
    expect(previewCalendarRange(picking, "2026-12-04", blocking)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-12-04" });
    // No hover, an earlier day, another Cycle's day or a day past one: no preview.
    expect(previewCalendarRange(picking, null, blocking)).toBeNull();
    expect(previewCalendarRange(picking, "2026-11-22", blocking)).toBeNull();
    expect(previewCalendarRange(picking, "2026-12-05", blocking)).toBeNull();
    expect(previewCalendarRange(picking, "2026-12-10", blocking)).toBeNull();

    expect(previewCalendarRange({ start: null, end: null }, "2026-11-25", blocking)).toBeNull();
    expect(previewCalendarRange({ start: "2026-11-21", end: "2026-11-21" }, "2026-11-25", blocking)).toBeNull();
  });

  it("derives exact per-day visual state from precomputed CalendarContext", () => {
    const picking = { start: "2026-12-07", end: null };
    const ctxPicking = createCalendarContext({
      today: "2026-12-08",
      selection: picking,
      hoverDay: "2026-12-10",
      cycles: all,
    });

    // Editing a Cycle unblocks its own days.
    const ctxEditing = createCalendarContext({
      today: "2026-12-08",
      selection: picking,
      hoverDay: null,
      cycles: all,
      editingId: lateDec.id,
    });
    expect(ctxEditing.blockingCycles).toEqual([nov, single]);
    expect(ctxPicking.preview).toEqual({ firstDay: "2026-12-07", lastDay: "2026-12-10" });

    expect(getCalendarDayState("2026-12-07", ctxPicking)).toMatchObject({
      dayOfMonth: 7,
      isToday: false,
      isStart: true,
      isEnd: false,
      isInRange: false,
      isInPreview: true,
      isPreviewEnd: false,
      isDisabled: false,
    });
    expect(getCalendarDayState("2026-12-08", ctxPicking)).toMatchObject({ isToday: true });
    expect(getCalendarDayState("2026-12-10", ctxPicking)).toMatchObject({
      isInPreview: true,
      isPreviewEnd: true,
    });
    expect(getCalendarDayState("2026-12-15", ctxPicking)).toMatchObject({
      isOtherCycle: true,
      isOtherCycleStart: true,
      isOtherCycleEnd: false,
    });
    expect(getCalendarDayState("2026-12-25", ctxPicking)).toMatchObject({
      isOtherCycle: true,
      isOtherCycleStart: false,
      isOtherCycleEnd: true,
    });
    expect(getCalendarDayState("2026-12-26", ctxPicking)).toMatchObject({
      isOtherCycle: false,
      isSpanBlocked: true,
      isDisabled: true,
    });

    // Committed single-day range marks both isStart and isEnd.
    const singleContext = createCalendarContext({
      today: "2026-12-08",
      selection: { start: "2026-12-08", end: "2026-12-08" },
      hoverDay: null,
      cycles: all,
    });
    expect(getCalendarDayState("2026-12-08", singleContext)).toMatchObject({
      isStart: true,
      isEnd: true,
      isInRange: true,
      isInPreview: false,
    });
  });
});
