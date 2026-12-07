import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  addMonths,
  buildMonthWeeks,
  compareMonths,
  cycleCoveringDay,
  cycleDayCount,
  cycleFromForm,
  cycleLabel,
  cyclesNewestFirst,
  ensureFocusableDay,
  getCalendarDayState,
  isCycleCoveringDay,
  isDayBlocked,
  matchingCycle,
  monthOfDay,
  moveCalendarFocus,
  otherCyclesFor,
  partitionCycles,
  previewCalendarRange,
  rangeOverlapsCycles,
  selectCalendarDay,
  shiftDay,
  shiftDayByMonths,
  syncViewMonthForFocus,
  validateCycleRange,
  weekdayOfDay,
} from "@/lib/cycles";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";

function errorKey(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (e instanceof UserError) return e.key;
    throw e;
  }
  throw new Error("expected a UserError");
}

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

describe("cycleFromForm / validateCycleRange", () => {
  it("accepts a multi-day Cycle and trims whitespace", () => {
    expect(cycleFromForm(form({ first_day: " 2026-12-01 ", last_day: "2026-12-28" }))).toEqual({
      first_day: "2026-12-01",
      last_day: "2026-12-28",
    });
  });

  it("allows a single-day Cycle where first_day equals last_day", () => {
    expect(validateCycleRange("2026-12-08", "2026-12-08")).toEqual({
      first_day: "2026-12-08",
      last_day: "2026-12-08",
    });
  });

  it("rejects a Cycle whose last day is before its first day", () => {
    expect(errorKey(() => cycleFromForm(form({ first_day: "2027-01-03", last_day: "2026-12-21" })))).toBe(
      "errors.cycleOrder",
    );
  });

  it("rejects missing, malformed, or impossible calendar days", () => {
    expect(errorKey(() => cycleFromForm(form({ first_day: "", last_day: "2026-12-21" })))).toBe("errors.invalidDays");
    expect(errorKey(() => cycleFromForm(form({ first_day: "2026-02-29", last_day: "2026-03-01" })))).toBe(
      "errors.invalidDays",
    );
    expect(errorKey(() => validateCycleRange("2026-12-1", "2026-12-10"))).toBe("errors.invalidDays");
  });
});

describe("cycleLabel", () => {
  const isoI18n = createI18n(localeSettings("en"), en);
  const dottedI18n = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);

  it("formats a single-day Cycle as a single localized date", () => {
    expect(cycleLabel(isoI18n, { firstDay: "2026-12-08", lastDay: "2026-12-08" })).toBe("2026-12-08");
    expect(cycleLabel(dottedI18n, { firstDay: "2026-12-08", lastDay: "2026-12-08" })).toBe("08.12.2026");
  });

  it("formats a multi-day Cycle as a localized date range", () => {
    expect(cycleLabel(isoI18n, { firstDay: "2026-12-01", lastDay: "2026-12-31" })).toBe("2026-12-01 – 2026-12-31");
    expect(cycleLabel(dottedI18n, { firstDay: "2026-12-01", lastDay: "2026-12-31" })).toBe("01.12.2026 – 31.12.2026");
  });
});

describe("isCycleCoveringDay / cycleCoveringDay", () => {
  const jan = { id: 1, firstDay: "2026-01-05", lastDay: "2026-01-31" };
  const feb = { id: 2, firstDay: "2026-02-02", lastDay: "2026-02-28" };
  const single = { id: 3, firstDay: "2026-03-05", lastDay: "2026-03-05" };

  it("treats firstDay and lastDay as inclusive boundaries", () => {
    expect(isCycleCoveringDay(jan, "2026-01-04")).toBe(false);
    expect(isCycleCoveringDay(jan, "2026-01-05")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-01-18")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-01-31")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-02-01")).toBe(false);
  });

  it("finds the Cycle covering a given day, including a single-day Cycle, and returns null in gaps", () => {
    const all = [jan, feb, single];
    expect(cycleCoveringDay(all, "2026-01-05")).toEqual(jan);
    expect(cycleCoveringDay(all, "2026-02-01")).toBeNull();
    expect(cycleCoveringDay(all, "2026-03-05")).toEqual(single);
    expect(cycleCoveringDay(all, "2026-03-06")).toBeNull();
  });
});

describe("partitionCycles", () => {
  const c = (id: number, firstDay: string, lastDay: string) => ({ id, firstDay, lastDay });

  it("splits Cycles into ascending current/upcoming and newest-first past relative to today", () => {
    const cycles = [
      c(4, "2026-12-15", "2027-01-10"),
      c(1, "2026-09-01", "2026-09-30"),
      c(3, "2026-11-20", "2026-11-24"),
      c(5, "2026-11-25", "2026-12-10"),
      c(2, "2026-10-05", "2026-11-19"),
    ];

    const { currentAndUpcoming, past } = partitionCycles(cycles, "2026-11-24");
    expect(currentAndUpcoming.map((x) => x.id)).toEqual([3, 5, 4]);
    expect(past.map((x) => x.id)).toEqual([2, 1]);
  });
});

describe("cyclesNewestFirst / matchingCycle", () => {
  const c1 = { id: 1, firstDay: "2026-10-01", lastDay: "2026-10-31" };
  const c2 = { id: 2, firstDay: "2026-11-01", lastDay: "2026-11-30" };
  const c3 = { id: 3, firstDay: "2026-12-05", lastDay: "2026-12-05" };

  it("sorts Cycles newest-first by firstDay without mutating the input array", () => {
    const input = [c1, c3, c2];
    expect(cyclesNewestFirst(input).map((x) => x.id)).toEqual([3, 2, 1]);
    expect(input.map((x) => x.id)).toEqual([1, 3, 2]);
  });

  it("matches an exact Cycle period and returns null for custom or off-by-one periods", () => {
    const all = [c1, c2, c3];
    expect(matchingCycle(all, { from: "2026-11-01", to: "2026-11-30" })).toEqual(c2);
    expect(matchingCycle(all, { from: "2026-12-05", to: "2026-12-05" })).toEqual(c3);
    expect(matchingCycle(all, { from: "2026-11-01", to: "2026-11-29" })).toBeNull();
    expect(matchingCycle(all, { from: "2026-11-02", to: "2026-11-30" })).toBeNull();
  });
});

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

  it("computes weekday numbers (1=Mon..7=Sun), day shifts, month shifts with clamping, and inclusive day counts", () => {
    // 2026-12-07 is a Monday, 2026-12-06 is a Sunday.
    expect(weekdayOfDay("2026-12-07")).toBe(1);
    expect(weekdayOfDay("2026-12-06")).toBe(7);

    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2024-03-01", -1)).toBe("2024-02-29");

    expect(shiftDayByMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(shiftDayByMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(shiftDayByMonths("2024-02-29", 12)).toBe("2025-02-28");

    expect(cycleDayCount({ firstDay: "2026-12-10", lastDay: "2026-12-10" })).toBe(1);
    expect(cycleDayCount({ firstDay: "2026-12-01", lastDay: "2026-12-28" })).toBe(28);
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
    expect(sunFirst[4]).toEqual(["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null]);

    // Feb 2021 started on Monday and had 28 days -> exact 4 rows.
    const exactFour = buildMonthWeeks({ year: 2021, month: 2 }, 1);
    expect(exactFour).toHaveLength(4);
    expect(exactFour[0][0]).toBe("2021-02-01");
    expect(exactFour[3][6]).toBe("2021-02-28");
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
    expect(rangeOverlapsCycles({ firstDay: "2026-12-01", lastDay: "2026-12-10" }, all)).toBe(true);
    expect(rangeOverlapsCycles({ firstDay: "2026-12-06", lastDay: "2026-12-14" }, all)).toBe(false);
  });

  it("marks other Cycles' days blocked, unlocks edited Cycle days, and blocks span-crossing end days", () => {
    const emptySelection = { start: null, end: null };
    const blockingAdd = otherCyclesFor(all);

    expect(isDayBlocked("2026-12-05", emptySelection, blockingAdd)).toEqual({
      isOtherCycle: true,
      isSpanBlocked: false,
      isDisabled: true,
    });
    expect(isDayBlocked("2026-12-06", emptySelection, blockingAdd)).toEqual({
      isOtherCycle: false,
      isSpanBlocked: false,
      isDisabled: false,
    });

    // Picking start in gap between nov (..Nov 20) and single (Dec 5):
    const pickingEnd = { start: "2026-11-25", end: null };
    // Same day (single-day Cycle) and gap up to Dec 4 remain selectable.
    expect(isDayBlocked("2026-11-25", pickingEnd, blockingAdd).isDisabled).toBe(false);
    expect(isDayBlocked("2026-12-04", pickingEnd, blockingAdd).isDisabled).toBe(false);
    // Single-day Cycle Dec 5 is blocked as another Cycle.
    expect(isDayBlocked("2026-12-05", pickingEnd, blockingAdd)).toEqual({
      isOtherCycle: true,
      isSpanBlocked: false,
      isDisabled: true,
    });
    // Gap days after Dec 5 (e.g. Dec 6, Dec 26) are span-blocked because [Nov 25, Dec 6] crosses Dec 5.
    expect(isDayBlocked("2026-12-06", pickingEnd, blockingAdd)).toEqual({
      isOtherCycle: false,
      isSpanBlocked: true,
      isDisabled: true,
    });
    expect(isDayBlocked("2026-12-26", pickingEnd, blockingAdd)).toEqual({
      isOtherCycle: false,
      isSpanBlocked: true,
      isDisabled: true,
    });
    // Earlier unblocked days (< start), even before nov, stay selectable so clicking before start can move start.
    expect(isDayBlocked("2026-11-21", pickingEnd, blockingAdd).isDisabled).toBe(false);
    expect(isDayBlocked("2026-11-01", pickingEnd, blockingAdd).isDisabled).toBe(false);

    // Editing the single-day Cycle (id: 2) unlocks Dec 5 and allows extending across Dec 5.
    const blockingEdit = otherCyclesFor(all, 2);
    expect(isDayBlocked("2026-12-05", emptySelection, blockingEdit).isDisabled).toBe(false);
    expect(isDayBlocked("2026-12-10", pickingEnd, blockingEdit).isDisabled).toBe(false);
    expect(isDayBlocked("2026-12-15", pickingEnd, blockingEdit).isOtherCycle).toBe(true);
    expect(isDayBlocked("2026-12-26", pickingEnd, blockingEdit).isSpanBlocked).toBe(true);
  });

  it("handles start click, hover preview, end click, single-day, reverse click, and restarting after complete", () => {
    // Idle -> click blocked day is ignored
    expect(selectCalendarDay({ start: null, end: null }, "2026-12-05", all)).toEqual({ start: null, end: null });

    // Idle -> click start in gap
    const s1 = selectCalendarDay({ start: null, end: null }, "2026-11-25", all);
    expect(s1).toEqual({ start: "2026-11-25", end: null });

    // Hover preview works on valid later days (including start itself and up to adjacent Dec 4)
    expect(previewCalendarRange(s1, "2026-11-25", all)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-11-25" });
    expect(previewCalendarRange(s1, "2026-12-04", all)).toEqual({ firstDay: "2026-11-25", lastDay: "2026-12-04" });
    // Hovering earlier day, blocked Cycle day, or span-crossing day gives no preview
    expect(previewCalendarRange(s1, "2026-11-22", all)).toBeNull();
    expect(previewCalendarRange(s1, "2026-12-05", all)).toBeNull();
    expect(previewCalendarRange(s1, "2026-12-10", all)).toBeNull();

    // Clicking a span-crossing or blocked day does not alter s1
    expect(selectCalendarDay(s1, "2026-12-05", all)).toEqual(s1);
    expect(selectCalendarDay(s1, "2026-12-10", all)).toEqual(s1);

    // Clicking before start moves start earlier (even across an earlier Cycle if that day is free)
    const sEarlier = selectCalendarDay(s1, "2026-11-21", all);
    expect(sEarlier).toEqual({ start: "2026-11-21", end: null });
    const sBeforeNov = selectCalendarDay(s1, "2026-11-01", all);
    expect(sBeforeNov).toEqual({ start: "2026-11-01", end: null });

    // Clicking start twice selects a single-day range
    const sSingle = selectCalendarDay(sEarlier, "2026-11-21", all);
    expect(sSingle).toEqual({ start: "2026-11-21", end: "2026-11-21" });
    expect(previewCalendarRange(sSingle, "2026-11-25", all)).toBeNull();

    // Clicking an end day adjacent to existing Cycles completes the range
    const sAdjacent = selectCalendarDay(sEarlier, "2026-12-04", all);
    expect(sAdjacent).toEqual({ start: "2026-11-21", end: "2026-12-04" });

    // From a completed range, clicking a free day starts a new range; blocked click keeps current range
    expect(selectCalendarDay(sAdjacent, "2026-12-05", all)).toEqual(sAdjacent);
    expect(selectCalendarDay(sAdjacent, "2026-12-06", all)).toEqual({ start: "2026-12-06", end: null });
  });

  it("supports shortening, extending, and shifting in place when editing an existing Cycle", () => {
    // Editing lateDec (Dec 15..25) while single (Dec 5) stays blocked:
    const initial = { start: lateDec.firstDay, end: lateDec.lastDay };

    // Unlocking lateDec lets us click inside it (Dec 18) and extend to Dec 31.
    const step1 = selectCalendarDay(initial, "2026-12-18", all, lateDec.id);
    expect(step1).toEqual({ start: "2026-12-18", end: null });
    const extended = selectCalendarDay(step1, "2026-12-31", all, lateDec.id);
    expect(extended).toEqual({ start: "2026-12-18", end: "2026-12-31" });

    // Or shift earlier into the Dec 6..14 gap and end inside its old dates (Dec 20).
    const shiftedStart = selectCalendarDay(extended, "2026-12-06", all, lateDec.id);
    expect(selectCalendarDay(shiftedStart, "2026-12-20", all, lateDec.id)).toEqual({
      start: "2026-12-06",
      end: "2026-12-20",
    });

    // Cannot bridge backwards into single (Dec 5) -> Dec 5 remains unselectable, and Dec 4 can't cross Dec 5.
    expect(selectCalendarDay(shiftedStart, "2026-12-05", all, lateDec.id)).toEqual(shiftedStart);
    const beforeSingle = selectCalendarDay(shiftedStart, "2026-12-04", all, lateDec.id);
    expect(beforeSingle).toEqual({ start: "2026-12-04", end: null });
    expect(selectCalendarDay(beforeSingle, "2026-12-10", all, lateDec.id)).toEqual(beforeSingle);

    // Can shorten an existing multi-day Cycle to a single day inside its old bounds.
    const shortenStart = selectCalendarDay(initial, "2026-12-20", all, lateDec.id);
    expect(selectCalendarDay(shortenStart, "2026-12-20", all, lateDec.id)).toEqual({
      start: "2026-12-20",
      end: "2026-12-20",
    });

    // Can fill a 1-day gap cleanly between two existing Cycles as a single-day Cycle.
    const tight = [
      { id: 10, firstDay: "2026-10-01", lastDay: "2026-10-10" },
      { id: 11, firstDay: "2026-10-12", lastDay: "2026-10-20" },
    ];
    const gapStart = selectCalendarDay({ start: null, end: null }, "2026-10-11", tight);
    expect(gapStart).toEqual({ start: "2026-10-11", end: null });
    expect(selectCalendarDay(gapStart, "2026-10-12", tight)).toEqual(gapStart);
    expect(selectCalendarDay(gapStart, "2026-10-10", tight)).toEqual(gapStart);
    expect(selectCalendarDay(gapStart, "2026-10-11", tight)).toEqual({
      start: "2026-10-11",
      end: "2026-10-11",
    });
  });

  it("derives exact per-day visual state for committed ranges, hover previews, today, and blocked cells", () => {
    const picking = { start: "2026-12-07", end: null };
    const ctxPicking = {
      today: "2026-12-08",
      selection: picking,
      hoverDay: "2026-12-10",
      cycles: all,
    };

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
    expect(getCalendarDayState("2026-12-08", ctxPicking)).toMatchObject({
      dayOfMonth: 8,
      isToday: true,
      isInPreview: true,
      isPreviewEnd: false,
    });
    expect(getCalendarDayState("2026-12-10", ctxPicking)).toMatchObject({
      isInPreview: true,
      isPreviewEnd: true,
    });
    expect(getCalendarDayState("2026-12-15", ctxPicking)).toMatchObject({
      isOtherCycle: true,
      isSpanBlocked: false,
      isDisabled: true,
    });
    expect(getCalendarDayState("2026-12-26", ctxPicking)).toMatchObject({
      isOtherCycle: false,
      isSpanBlocked: true,
      isDisabled: true,
    });

    // Committed single-day range marks both isStart and isEnd.
    const singleRange = getCalendarDayState("2026-12-08", {
      today: "2026-12-08",
      selection: { start: "2026-12-08", end: "2026-12-08" },
      hoverDay: null,
      cycles: all,
    });
    expect(singleRange).toMatchObject({
      isToday: true,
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
    expect(moveCalendarFocus("2026-12-09", "Enter")).toBeNull();
  });

  it("keeps viewMonth aligned with focusedDay for both 1-month and 2-month layouts", () => {
    const dec = { year: 2026, month: 12 };
    // Desktop (2 months: Dec + Jan)
    expect(syncViewMonthForFocus(dec, "2027-01-15", 2)).toEqual(dec);
    expect(syncViewMonthForFocus(dec, "2027-02-01", 2)).toEqual({ year: 2027, month: 1 });
    expect(syncViewMonthForFocus(dec, "2026-11-30", 2)).toEqual({ year: 2026, month: 11 });

    // Mobile (1 month: Dec)
    expect(syncViewMonthForFocus(dec, "2026-12-31", 1)).toEqual(dec);
    expect(syncViewMonthForFocus(dec, "2027-01-01", 1)).toEqual({ year: 2027, month: 1 });
    expect(syncViewMonthForFocus(dec, "2026-11-30", 1)).toEqual({ year: 2026, month: 11 });

    // ensureFocusableDay falls back to the 1st of viewMonth only when focusedDay leaves visible months
    expect(ensureFocusableDay("2027-01-10", dec, 2)).toBe("2027-01-10");
    expect(ensureFocusableDay("2027-01-10", dec, 1)).toBe("2026-12-01");
    expect(ensureFocusableDay("2026-11-20", dec, 2)).toBe("2026-12-01");
  });
});
