// Staff Home's attendance rates (`homeRates`) against the local stack: only saved Roll calls
// count, today and the week are facility-local, the trend pairs each of the last 7 days with
// the same weekday a week earlier, and the counts the database hands Home (`saved_mark_counts`)
// give exactly the rates the Cells themselves give. The database
// is shared, so every number is compared with a baseline read before the test's own Roll calls
// (and the baseline is only exact when nothing else changes concurrently).
import { beforeAll, describe, expect, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { localDayKey, localToDate, shiftDayKey } from "@/lib/time";
import { homeRates, TREND_DAYS, type HomeRates } from "@/modules/attendance/home-rates";
import * as lists from "@/modules/attendance/lists";
import { dailyRates, lastDays, periodRate, weekOverWeek } from "@/modules/attendance/rate";
import { rateCells } from "@/modules/attendance/rate-cells";
import * as rollCalls from "@/modules/attendance/roll-calls";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let admin: UserClient;
let marks: Awaited<ReturnType<typeof fx.seededMarks>>;

beforeAll(async () => {
  [staff, admin, marks] = await Promise.all([fx.staff().then(signIn), fx.facilityAdmin().then(signIn), fx.seededMarks()]);
});

/** Takes a Roll call of `marked` students (a null mark leaves them unmarked), saved unless `open`. */
async function take(marked: [studentId: number, markId: number | null][], { open = false } = {}) {
  const title = await fx.rollCallTitle("Home rates");
  const { id } = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: marked.map(([s]) => s) });
  for (const [studentId, markId] of marked) if (markId !== null) await rollCalls.setMark(staff, id, studentId, markId);
  if (!open) await rollCalls.save(staff, id);
  return id;
}

describe("homeRates", () => {
  test("a Roll call that is still open is ignored, and counts once it is saved", async () => {
    const now = new Date();
    const [ada, ben] = await Promise.all([fx.student(), fx.student()]);
    await take([[ben.id, marks.present.id]]); // so today has a rate whatever else is in the database
    const before = (await homeRates(staff, now))!;

    const id = await take([[ada.id, marks.absent.id]], { open: true });
    expect(await homeRates(staff, now)).toEqual(before);

    await rollCalls.save(staff, id);
    const after = (await homeRates(staff, now))!;
    // An absent mark counts 0%, so the day's and the week's rates fall.
    expect(after.today.percent!).toBeLessThan(before.today.percent!);
    expect(after.week.percent!).toBeLessThan(before.week.percent!);
    expect(after.trend.at(-1)!.current.percent!).toBeLessThan(before.trend.at(-1)!.current.percent!);
  });

  test("pairs the last 7 facility-local days, ending today, with the 7 before, with today and the week as the Monday-to-Sunday period", async () => {
    const now = new Date();
    const rates = (await homeRates(staff, now))!;
    const today = localDayKey(now);
    expect(rates.trend).toHaveLength(TREND_DAYS / 2);
    expect(rates.trend.at(-1)!.current.day).toBe(today);
    expect(rates.trend.at(-1)!.previous.day).toBe(shiftDayKey(today, -7));
    expect(rates.trend[0].previous.day).toBe(shiftDayKey(today, 1 - TREND_DAYS));
    expect(rates.trendPeriod).toEqual({ from: shiftDayKey(today, 1 - TREND_DAYS), to: today });
    expect(rates.today.period).toEqual({ from: today, to: today });
    expect(rates.week.period.to).toBe(shiftDayKey(rates.week.period.from, 6));
    expect(rates.levels).toEqual(expect.objectContaining({ lower: expect.any(Number), upper: expect.any(Number) }));
  });

  test("a saved Roll call backdated into the trend shows on its own day, and a day without one stays a gap", async () => {
    const now = new Date();
    const threeDaysAgo = shiftDayKey(localDayKey(now), -3);
    const tenDaysAgo = shiftDayKey(localDayKey(now), -10);
    const student = await fx.student();
    const [recent, weekBefore] = [await take([[student.id, marks.present.id]]), await take([[student.id, marks.present.id]])];
    backdateRollCalls({ [recent]: `${threeDaysAgo}T10:00:00Z`, [weekBefore]: `${tenDaysAgo}T10:00:00Z` });

    const rates = (await homeRates(staff, now))!;
    expect(rates.trend.find((d) => d.current.day === threeDaysAgo)!.current.percent).not.toBeNull();
    expect(rates.trend.find((d) => d.previous.day === tenDaysAgo)!.previous.percent).not.toBeNull();
    // A Roll call 20 days back is outside the 14 days.
    const old = await take([[student.id, marks.absent.id]]);
    backdateRollCalls({ [old]: `${shiftDayKey(localDayKey(now), -20)}T10:00:00Z` });
    const again = (await homeRates(staff, now))!;
    expect(again.trend).toEqual(rates.trend);
  });

  test("gives the rates the Cells themselves give, mark weights, unmarked Cells, retired marks and day bounds included", async () => {
    // Friday 30 October 2093 in Berlin; summer time ended on Sunday the 25th (a 25 hour day). The
    // trend runs from the 17th, the week from Monday the 26th to Sunday 1 November.
    const now = localToDate("2093-10-30T12:00");
    const [ada, ben, cem, dan] = await Promise.all([fx.student(), fx.student(), fx.student(), fx.student()]);
    const [late, trip, unweighted] = await Promise.all([fx.rollCallMark("Late"), fx.rollCallMark("Trip"), fx.rollCallMark("Unweighted")]);
    await lists.updateMark(admin, late.id, { ...late, weight: 75 });
    await lists.updateMark(admin, trip.id, { ...trip, weight: 50 });
    const { present, absent, excused } = { present: marks.present.id, absent: marks.absent.id, excused: marks.excused.id };

    const taken: Record<string, [startedAt: string, marked: [number, number | null][], open?: boolean]> = {
      dayBefore: ["2093-10-16T23:59", [[ada.id, absent]]],
      firstDay: ["2093-10-17T00:00", [[ada.id, present], [ben.id, late.id], [cem.id, null]]],
      morning: ["2093-10-20T08:00", [[ada.id, trip.id], [ben.id, unweighted.id], [cem.id, excused]]],
      afternoon: ["2093-10-20T14:00", [[ada.id, absent], [ben.id, present], [cem.id, present], [dan.id, late.id]]],
      longDay: ["2093-10-25T23:30", [[ada.id, present], [ben.id, absent]]],
      monday: ["2093-10-26T00:00", [[ada.id, late.id], [ben.id, late.id]]],
      today: ["2093-10-30T07:00", [[ada.id, present], [ben.id, absent], [cem.id, excused], [dan.id, null]]],
      stillOpen: ["2093-10-30T09:00", [[ada.id, absent]], true],
      tomorrow: ["2093-10-31T10:00", [[ada.id, absent]]],
      nextWeek: ["2093-11-02T00:00", [[ada.id, present]]],
    };
    const startedAt: Record<number, string> = {};
    for (const [at, marked, open] of Object.values(taken)) startedAt[await take(marked, { open })] = localToDate(at).toISOString();
    backdateRollCalls(startedAt);
    // Retired after marking (a retired mark can't be given), still counting with its weight.
    await lists.retireMark(admin, trip.id, true);

    const rates = (await homeRates(staff, now))!;

    // The Cells of the same days, counted one by one.
    const days = lastDays(now, TREND_DAYS);
    const loaded = (await rateCells(staff, { from: days[0], to: rates.week.period.to }))!;
    const { cells, marks: weighted } = loaded;
    expect(rates).toEqual<HomeRates>({
      levels: loaded.levels,
      today: { period: rates.today.period, percent: periodRate({ cells, marks: weighted, period: rates.today.period }) },
      week: { period: rates.week.period, percent: periodRate({ cells, marks: weighted, period: rates.week.period }) },
      trend: weekOverWeek(dailyRates({ cells, marks: weighted, days })),
      trendPeriod: { from: days[0], to: days.at(-1)! },
    });

    // And by hand: today (100 + 0) / 2; the week adds Monday's two lates and tomorrow's absent.
    expect(rates.today.percent).toBe(50);
    expect(rates.week).toEqual({ period: { from: "2093-10-26", to: "2093-11-01" }, percent: (75 + 75 + 100 + 0 + 0) / 5 });
    const daily = Object.fromEntries(rates.trend.flatMap(({ previous, current }) => [previous, current]).map((d) => [d.day, d.percent]));
    expect(daily).toEqual({
      ...Object.fromEntries(days.map((day) => [day, null])),
      "2093-10-17": (100 + 75) / 2,
      "2093-10-20": (50 + 0 + 100 + 100 + 75) / 5,
      "2093-10-25": 50,
      "2093-10-26": 75,
      "2093-10-30": 50,
    });
  });
});
