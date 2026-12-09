import { describe, expect, it } from "vitest";
import {
  addMonths,
  buildMonthWeeks,
  buildSixWeekGrid,
  compareMonths,
  createCalendarContext,
  cycleDayCount,
  ensureFocusableDay,
  getCalendarDayState,
  isDayBlocked,
  monthOfDay,
  moveCalendarFocus,
  otherCyclesFor,
  previewCalendarRange,
  rangeOverlapsCycles,
  selectCalendarDay,
  shiftDayByMonths,
  syncViewMonthForFocus,
} from "@/lib/cycle-range-calendar";

describe("calendar month & day arithmetic", () => {
  it("extracts, compares, and steps calendar months across year boundaries", () => {
    expect(monthOfDay("2026-12-15")).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 3 }, -14)).toEqual({ year: 2025, month: 1 });
    expect(compareMonths({ year: 2026, month: 12 }, { year: 2027, month: 1 })).toBeLessThan(0);
    expect(compareMonths({ year: 2026, month: 12 }, { year: 2026, month: 12 })).toBe(0);
    expect(compareMonths({ year: 2027, month: 2 }, { year: 2026, month: 12 })).toBeGreaterThan(0);
  });

  it("computes month shifts with end-of-month clamping and inclusive day counts across DST", () => {
    expect(shiftDayByMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(shiftDayByMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(shiftDayByMonths("2024-02-29", 12)).toBe("2025-02-28");

    expect(cycleDayCount({ firstDay: "2026-12-10", lastDay: "2026-12-10" })).toBe(1);
    // Spans DST transition (March 2026 in Europe/Berlin) without off-by-one drift.
    expect(cycleDayCount({ firstDay: "2026-03-20", lastDay: "2026-04-05" })).toBe(17);
  });

  it("builds 7-column week grids respecting weekStart and padding leading/trailing blanks", () => {
    // Dec 2026: 1st is Tuesday (weekday 2), 31 days.
    const monFirst = buildMonthWeeks({ year: 2026, month: 12 }, 1);
    expect(monFirst).toHaveLength(5);
    expect(monFirst[0]).toEqual([
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(monFirst[4]).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null, null]);

    // Sunday-first weekStart = 7: Dec 1 (Tue) sits at index 2.
    const sunFirst = buildMonthWeeks({ year: 2026, month: 12 }, 7);
    expect(sunFirst[0]).toEqual([
      null,
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);

    // Feb 2021 started on Monday and had 28 days -> exact 4 rows.
    const exactFour = buildMonthWeeks({ year: 2021, month: 2 }, 1);
    expect(exactFour).toHaveLength(4);
    expect(exactFour[0][0]).toBe("2021-02-01");
    expect(exactFour[3][6]).toBe("2021-02-28");
  });
});

describe("single-date picker six-week grid", () => {
  it.each([
    // Dec 2026 starts on a Tuesday: Monday-first pads one November day, Sunday-first pads two.
    { weekStart: 1, first: "2026-11-30", last: "2027-01-10" },
    { weekStart: 7, first: "2026-11-29", last: "2027-01-09" },
  ])("always spans 42 days from the weekStart=$weekStart day on or before the 1st", ({ weekStart, first, last }) => {
    const grid = buildSixWeekGrid({ year: 2026, month: 12 }, weekStart);
    expect(grid).toHaveLength(42);
    expect([grid[0], grid[41]]).toEqual([first, last]);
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

  it("handles start click, hover preview, end click, single-day, reverse click, and restarting after complete", () => {
    const blocking = otherCyclesFor(all);

    // Idle -> click blocked day is ignored
    expect(selectCalendarDay({ start: null, end: null }, "2026-12-05", blocking)).toEqual({ start: null, end: null });

    // Idle -> click start in gap
    const s1 = selectCalendarDay({ start: null, end: null }, "2026-11-25", blocking);
    expect(s1).toEqual({ start: "2026-11-25", end: null });

    // Hover preview works on valid later days (including start itself and up to adjacent Dec 4)
    expect(previewCalendarRange(s1, "2026-11-25", blocking)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-11-25" });
    expect(previewCalendarRange(s1, "2026-12-04", blocking)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-12-04" });
    // No hover, or hovering an earlier day or a blocked Cycle day, gives no preview
    expect(previewCalendarRange(s1, null, blocking)).toBeNull();
    expect(previewCalendarRange(s1, "2026-11-22", blocking)).toBeNull();
    expect(previewCalendarRange(s1, "2026-12-05", blocking)).toBeNull();

    // Clicking a span-crossing day does not alter s1
    expect(selectCalendarDay(s1, "2026-12-10", blocking)).toEqual(s1);

    // Clicking before start moves start earlier (even across an earlier Cycle if that day is free)
    const sEarlier = selectCalendarDay(s1, "2026-11-21", blocking);
    expect(sEarlier).toEqual({ start: "2026-11-21", end: null });

    // Clicking start twice selects a single-day range
    const sSingle = selectCalendarDay(sEarlier, "2026-11-21", blocking);
    expect(sSingle).toEqual({ start: "2026-11-21", end: "2026-11-21" });
    expect(previewCalendarRange(sSingle, "2026-11-25", blocking)).toBeNull();

    // Clicking an end day adjacent to existing Cycles completes the range
    const sAdjacent = selectCalendarDay(sEarlier, "2026-12-04", blocking);
    expect(sAdjacent).toEqual({ start: "2026-11-21", end: "2026-12-04" });

    // From a completed range, clicking a free day starts a new range
    expect(selectCalendarDay(sAdjacent, "2026-12-06", blocking)).toEqual({ start: "2026-12-06", end: null });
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

describe("range-calendar keyboard navigation & view month sync", () => {
  it("moves focus by arrows, Home/End, PageUp/PageDown (with Shift), and respects RTL and weekStart", () => {
    // 2026-12-09 is Wednesday (weekday 3).
    expect(moveCalendarFocus("2026-12-09", "ArrowLeft")).toBe("2026-12-08");
    expect(moveCalendarFocus("2026-12-09", "ArrowRight")).toBe("2026-12-10");
    expect(moveCalendarFocus("2026-12-09", "ArrowLeft", { isRtl: true })).toBe("2026-12-10");
    expect(moveCalendarFocus("2026-12-09", "ArrowRight", { isRtl: true })).toBe("2026-12-08");
    expect(moveCalendarFocus("2026-12-09", "ArrowUp")).toBe("2026-12-02");
    expect(moveCalendarFocus("2026-12-09", "ArrowDown")).toBe("2026-12-16");

    // Home / End respect weekStart (Monday=1 vs Sunday=7)
    expect(moveCalendarFocus("2026-12-09", "Home", { weekStart: 1 })).toBe("2026-12-07");
    expect(moveCalendarFocus("2026-12-09", "End", { weekStart: 1 })).toBe("2026-12-13");
    expect(moveCalendarFocus("2026-12-09", "Home", { weekStart: 7 })).toBe("2026-12-06");
    expect(moveCalendarFocus("2026-12-09", "End", { weekStart: 7 })).toBe("2026-12-12");

    // PageUp / PageDown clamp month ends and jump years with Shift
    expect(moveCalendarFocus("2026-01-31", "PageDown")).toBe("2026-02-28");
    expect(moveCalendarFocus("2026-02-28", "PageUp")).toBe("2026-01-28");
    expect(moveCalendarFocus("2024-02-29", "PageDown", { shiftKey: true })).toBe("2025-02-28");
    expect(moveCalendarFocus("2025-02-28", "PageUp", { shiftKey: true })).toBe("2024-02-28");

    // Unrelated keys return null so normal browser behavior is preserved
    expect(moveCalendarFocus("2026-12-09", "Escape")).toBeNull();
  });

  it("keeps viewMonth aligned with focusedDay for both 1-month and 2-month layouts", () => {
    const dec = { year: 2026, month: 12 };
    // Desktop (2 months: Dec + Jan)
    expect(syncViewMonthForFocus(dec, "2027-01-15", 2)).toEqual(dec);
    expect(syncViewMonthForFocus(dec, "2027-02-01", 2)).toEqual({ year: 2027, month: 1 });
    expect(syncViewMonthForFocus(dec, "2026-11-30", 2)).toEqual({ year: 2026, month: 11 });

    // Mobile (1 month: Dec)
    expect(syncViewMonthForFocus(dec, "2027-01-01", 1)).toEqual({ year: 2027, month: 1 });

    // ensureFocusableDay falls back to the 1st of viewMonth only when focusedDay leaves visible months
    expect(ensureFocusableDay("2027-01-10", dec, 2)).toBe("2027-01-10");
    expect(ensureFocusableDay("2027-01-10", dec, 1)).toBe("2026-12-01");
    expect(ensureFocusableDay("2026-11-20", dec, 2)).toBe("2026-12-01");
  });
});
