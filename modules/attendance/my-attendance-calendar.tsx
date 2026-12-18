// Attendance's part of a Student account's Home (docs/CONTEXT.md, "My attendance"; ADR 0012): the
// last 4 weeks as a Monday-aligned calendar, each day one small block per marked Roll call in time
// order, coloured by its mark, with a legend of the marks' icons or codes; it opens the My
// attendance page. Same read as that page (`myRollCalls`, from the grid's first day), so the same
// rules hold: own marks, saved Roll calls only, nothing unmarked.
import "server-only";
import Link from "next/link";
import { SummaryCard } from "@/components/summary-card";
import { Tip } from "@/components/ui/tooltip";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { localDayKey, nextDayKey } from "@/lib/time";
import { MarkBadge } from "./components/mark-icon";
import { mondayAlignedFourWeeks } from "./four-weeks";
import { myRollCalls, type MyRollCall } from "./my-attendance";

type Mark = MyRollCall["mark"];

export type Calendar = {
  /** First (a Monday) and last (today) facility day shown. */
  from: string;
  to: string;
  /** Every day from `from` to `to`, each with its marked Roll calls in time order. */
  days: { day: string; marks: MyRollCall[] }[];
  /** The marks the calendar shows, each once. */
  legend: Mark[];
  /**
   * Shown when the grid holds no marks: "No roll calls yet" when the student has no marks at all,
   * else "None in the last 4 weeks"; null when it holds some.
   */
  empty: string | null;
};

async function loadCalendar({ supabase, i18n, now }: StudentHomeContext): Promise<Calendar> {
  const window = mondayAlignedFourWeeks(now);
  const rollCalls = await myRollCalls(supabase, { from: window.from });
  const byDay = Map.groupBy(rollCalls, (rc) => localDayKey(rc.startedAt));
  const days: Calendar["days"] = [];
  for (let day = window.from; day <= window.to; day = nextDayKey(day)) {
    days.push({ day, marks: (byDay.get(day) ?? []).toSorted((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)) });
  }
  const shown = new Map(days.flatMap((d) => d.marks.map((rc) => [rc.mark.id, rc.mark] as const)));
  const markedBefore = shown.size === 0 && (await myRollCalls(supabase, { limit: 1 })).length > 0;
  return {
    from: window.from,
    to: window.to,
    days,
    legend: [...shown.values()].toSorted((a, b) => a.id - b.id),
    empty: shown.size > 0 ? null : i18n.t(markedBefore ? "attendance.my.noneInWindow" : "attendance.my.empty"),
  };
}

const swatch = (color: string) => ({ "--c": color }) as React.CSSProperties;

function CalendarPart({ data, ctx: { i18n } }: { data: Calendar; ctx: StudentHomeContext }) {
  const { t, f } = i18n;
  const label = t("attendance.my.window", { from: f.isoDate(data.from), to: f.isoDate(data.to) });
  return (
    <SummaryCard
      id="my-attendance"
      title={t("attendance.my.title")}
      link={{ href: "/me/attendance", label: t("attendance.my.title") }}
    >
      <Link href="/me/attendance" aria-label={label} className="block rounded-lg">
        <div aria-hidden className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] text-mute">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <span key={n} className="truncate">
              {f.weekday(n, "short")}
            </span>
          ))}
          {data.days.map(({ day, marks }) => {
            const tip = marks.map((rc) => `${f.time(rc.startedAt)} ${rc.title}: ${rc.mark.code} ${rc.mark.name}`).join("\n");
            return (
              <Tip key={day} label={tip} describe plain>
                <span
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
              </Tip>
            );
          })}
        </div>
      </Link>
      {data.empty ? (
        <p className="mt-3 text-sm text-mute">{data.empty}</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-mute" aria-label={t("attendance.my.legend")}>
          {data.legend.map((mark) => (
            <li key={mark.id} className="inline-flex items-center gap-1.5">
              <MarkBadge mark={mark} />
              {mark.name}
            </li>
          ))}
        </ul>
      )}
    </SummaryCard>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "my-attendance", column: "side", order: 20, load: loadCalendar, Part: CalendarPart }),
];
