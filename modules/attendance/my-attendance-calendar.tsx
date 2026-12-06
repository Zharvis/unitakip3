// Attendance's part of a Student account's Home (docs/CONTEXT.md, "My attendance"; ADR 0012): the
// last 4 weeks as a Monday-aligned calendar, each day one small block per marked Roll call in time
// order, coloured by its mark, with a legend; it opens the My attendance page. Same read as that
// page (`myAttendance`), so the same rules hold: own marks, saved Roll calls only, nothing unmarked.
import "server-only";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, btn } from "@/components/ui";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { localDayKey, nextDayKey } from "@/lib/time";
import { myAttendance, type MyRollCall } from "./my-attendance";

type Mark = MyRollCall["mark"];

export type Calendar = {
  /** First (a Monday) and last (today) facility day shown. */
  from: string;
  to: string;
  /** Every day from `from` to `to`, each with its marked Roll calls in time order. */
  days: { day: string; marks: MyRollCall[] }[];
  /** The marks the calendar shows, each once. */
  legend: Mark[];
  /** "No roll calls yet" when the 4 weeks hold no marks, else null. */
  empty: string | null;
};

async function loadCalendar({ supabase, i18n, now }: StudentHomeContext): Promise<Calendar> {
  const { window, rollCalls } = await myAttendance(supabase, { now });
  const byDay = Map.groupBy(rollCalls, (rc) => localDayKey(rc.startedAt));
  const days: Calendar["days"] = [];
  for (let day = window.from; day <= window.to; day = nextDayKey(day)) {
    days.push({ day, marks: (byDay.get(day) ?? []).toSorted((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)) });
  }
  const shown = new Map(days.flatMap((d) => d.marks.map((rc) => [rc.mark.id, rc.mark] as const)));
  return {
    from: window.from,
    to: window.to,
    days,
    legend: [...shown.values()].toSorted((a, b) => a.id - b.id),
    empty: shown.size === 0 ? i18n.t("attendance.my.empty") : null,
  };
}

const swatch = (color: string) => ({ "--c": color }) as React.CSSProperties;

function CalendarPart({ data, ctx: { i18n } }: { data: Calendar; ctx: StudentHomeContext }) {
  const { t, f } = i18n;
  const label = t("attendance.my.window", { from: f.isoDate(data.from), to: f.isoDate(data.to) });
  return (
    <Card
      aria-labelledby="home-my-attendance"
      title={<span id="home-my-attendance">{t("attendance.my.title")}</span>}
      actions={
        <Link href="/me/attendance" className={btn.ghost} aria-label={t("attendance.my.title")}>
          <ArrowRight aria-hidden className="rtl:-scale-x-100" />
        </Link>
      }
    >
      <Link href="/me/attendance" aria-label={label} className="block rounded-lg">
        <div aria-hidden className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] text-mute">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <span key={n} className="truncate">
              {f.weekday(n, "short")}
            </span>
          ))}
          {data.days.map(({ day, marks }) => (
            <span
              key={day}
              title={marks.map((rc) => `${f.time(rc.startedAt)} ${rc.title}: ${rc.mark.name}`).join("\n") || undefined}
              className={`flex aspect-square min-w-0 flex-col items-center justify-between rounded-md bg-sunken p-1 ${
                day === data.to ? "ring-2 ring-pine" : ""
              }`}
            >
              <span className="leading-none tabular-nums">{Number(day.slice(8))}</span>
              <span className="flex w-full gap-0.5">
                {marks.map((rc) => (
                  <span key={rc.rollCallId} className="mark-bar h-2 min-w-0 flex-1 rounded-sm" style={swatch(rc.mark.color)} />
                ))}
              </span>
            </span>
          ))}
        </div>
      </Link>
      {data.empty ? (
        <p className="mt-3 text-sm text-mute">{data.empty}</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-mute" aria-label={t("attendance.my.legend")}>
          {data.legend.map((mark) => (
            <li key={mark.id} className="inline-flex items-center gap-1">
              <span aria-hidden className="mark-bar size-2.5 rounded-sm" style={swatch(mark.color)} />
              {mark.name}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "my-attendance", column: "side", order: 20, load: loadCalendar, Part: CalendarPart }),
];
