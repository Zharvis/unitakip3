// Pure, client-safe shaping of one student's attendance history, shared by staff's per-student
// page and a Student account's My attendance (docs/modules/attendance.md, "My attendance" and
// "Student attendance page"): Roll calls grouped into Monday-aligned facility weeks and days,
// headed "Today" / "Yesterday" / a weekday, totals per mark, the not-present filter and paging.
import type { I18n } from "@/lib/i18n/core";
import { dayWeekday, localDayKey, shiftDayKey } from "@/lib/time";
import type { MarkKey } from "./lists";
import type { Status } from "./roll-calls";

/** `?show=not-present` narrows a student's history to marks other than present. */
export const NOT_PRESENT = "not-present";

export type HistoryDay<T> = { day: string; items: T[] };
/** A Monday-to-Sunday facility week (`from`/`to` inclusive) and its days with items, newest first. */
export type HistoryWeek<T> = { from: string; to: string; days: HistoryDay<T>[] };

/** The Monday of `day`'s Monday-to-Sunday week. */
function mondayOf(day: string): string {
  return shiftDayKey(day, 1 - dayWeekday(day));
}

/**
 * Newest-first items grouped by facility week (Monday to Sunday), then by facility day, keeping
 * their order. Only weeks and days with items appear.
 */
export function weeksOf<T extends { startedAt: string }>(items: readonly T[]): HistoryWeek<T>[] {
  const weeks: HistoryWeek<T>[] = [];
  for (const item of items) {
    const day = localDayKey(item.startedAt);
    const from = mondayOf(day);
    let week = weeks.at(-1);
    if (week?.from !== from) weeks.push((week = { from, to: shiftDayKey(from, 6), days: [] }));
    let entry = week.days.at(-1);
    if (entry?.day !== day) week.days.push((entry = { day, items: [] }));
    entry.items.push(item);
  }
  return weeks;
}

/** A day's heading: "Today", "Yesterday", or its weekday (the week heading carries the dates). */
export function dayHeading({ t, f }: Pick<I18n, "t" | "f">, day: string, today: string): string {
  if (day === today) return t("attendance.history.today");
  if (day === shiftDayKey(today, -1)) return t("attendance.history.yesterday");
  return f.weekday(dayWeekday(day), "long");
}

/**
 * A week's heading: "This week" / "Last week" with its days as the caption, or else its days as
 * the label itself.
 */
export function weekHeading(
  { t, f }: Pick<I18n, "t" | "f">,
  week: { from: string; to: string },
  today: string,
): { label: string; range: string | null } {
  const range = t("attendance.history.range", { from: f.isoDate(week.from), to: f.isoDate(week.to) });
  const thisMonday = mondayOf(today);
  if (week.from === thisMonday) return { label: t("attendance.history.thisWeek"), range };
  if (week.from === shiftDayKey(thisMonday, -7)) return { label: t("attendance.history.lastWeek"), range };
  return { label: range, range: null };
}

type TotalledMark = { id: number; key: MarkKey | null; name: string; code: string; color: string };

/**
 * How often each mark was given in the saved Roll calls (open ones don't count, as for the
 * Attendance rate), in the order of `list` (the marks' list order), and how many saved rows are
 * unmarked. A mark missing from `list` comes last.
 */
export function markTotals<M extends TotalledMark>(
  rows: readonly { status: Status; mark: M | null }[],
  list: readonly { id: number }[],
): { marks: { mark: M; count: number }[]; unmarked: number } {
  const byId = new Map<number, { mark: M; count: number }>();
  let unmarked = 0;
  for (const { status, mark } of rows) {
    if (status !== "saved") continue;
    if (!mark) unmarked++;
    else {
      const entry = byId.get(mark.id);
      if (entry) entry.count++;
      else byId.set(mark.id, { mark, count: 1 });
    }
  }
  const position = new Map(list.map((m, i) => [m.id, i]));
  const at = (id: number) => position.get(id) ?? list.length;
  return { marks: [...byId.values()].sort((a, b) => at(a.mark.id) - at(b.mark.id)), unmarked };
}

/** Rows with a mark other than present: the not-present filter (unmarked rows are left out). */
export function notPresentOnly<R extends { mark: { key: MarkKey | null } | null }>(rows: readonly R[]): R[] {
  return rows.filter((r) => r.mark !== null && r.mark.key !== "present");
}

/**
 * The first `?count=` items (`size` when missing or invalid, rounded to whole pages), and the
 * count that shows one page more while any remain (else null).
 */
export function historyPage<T>(items: readonly T[], count: string | undefined, size: number): { shown: T[]; next: number | null } {
  const asked = Number(count);
  const limit = Number.isInteger(asked) && asked > 0 ? Math.ceil(asked / size) * size : size;
  return { shown: items.slice(0, limit), next: items.length > limit ? limit + size : null };
}
