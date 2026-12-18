// Schedules' parts of a Student account's Home (ADR 0012): today (now and next, the rest of the
// day, under My week's paused / Holiday mode note) and a preview of tomorrow. Both read what My
// week reads, for the signed-in Student account's own Student.
import "server-only";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { localDayKey, localToDate, localWeekday, nextDayKey } from "@/lib/time";
import { SummaryCard } from "@/components/summary-card";
import { Empty, Notice } from "@/components/ui";
import * as board from "./board";
import { blockEnd, isFreeDay, restOfToday } from "./block-times";
import { BlockCard, DayBlocks } from "./components/day-blocks";
import { pausedNote } from "./paused-note";
import * as uniPlan from "./uni-plan";

/** Today on Home: the Block now, the next one, the day's Blocks not yet over, and the paused note. */
export type Today = {
  /** My week's paused / Holiday mode note, null while the Uni plan isn't paused. */
  note: string | null;
  now: board.TimedBlock | null;
  next: (board.TimedBlock & { startsAt: string }) | null;
  /** Today's Blocks that haven't ended yet, the current one first; empty when only that one is left. */
  rest: board.WeekBlock[];
};

async function loadToday({ supabase, i18n, studentId, now }: StudentHomeContext): Promise<Today> {
  const [plan, current, next, day] = await Promise.all([
    uniPlan.of(supabase, studentId),
    board.now(supabase, i18n.t, now, studentId),
    board.next(supabase, i18n.t, now, studentId),
    board.day(supabase, i18n.t, now, studentId),
  ]);
  return {
    note: plan ? pausedNote(i18n, plan) : null,
    now: current,
    next,
    rest: restOfToday(day, now),
  };
}

function TodayPart({ data, ctx: { i18n, now } }: { data: Today; ctx: StudentHomeContext }) {
  const { t, f } = i18n;
  return (
    <SummaryCard id="today" title={t("myWeek.today")} link={{ href: "/me/week", label: t("nav.myWeek"), showLabel: true }}>
      <div className="flex flex-col gap-4">
        {data.note && <Notice tone="amber">{data.note}</Notice>}
        <div className="grid gap-3 sm:grid-cols-2">
          {data.now && (
            <BlockCard
              heading={t("next.now")}
              block={data.now.block}
              when={data.now.endsAt && t("myWeek.until", { time: blockEnd(f, data.now.endsAt, now) })}
              i18n={i18n}
              level={3}
            />
          )}
          {data.next ? (
            <BlockCard
              heading={t("next.title")}
              block={data.next.block}
              when={t(localDayKey(data.next.startsAt) !== localDayKey(now) ? "myWeek.fromTomorrow" : "myWeek.from", {
                time: f.time(data.next.startsAt),
              })}
              i18n={i18n}
              level={3}
            />
          ) : (
            <div className="flex flex-col gap-1 rounded-[var(--radius-room)] bg-sunken p-4">
              <h3 className="text-sm font-bold text-mute">{t("next.title")}</h3>
              <Empty>{t("next.none")}</Empty>
            </div>
          )}
        </div>
        <section className="flex flex-col gap-1" aria-labelledby="home-rest-of-today">
          <h3 id="home-rest-of-today" className="text-sm font-bold text-mute">
            {t("schedules.home.restOfToday")}
          </h3>
          {data.rest.length > 0 ? (
            <DayBlocks blocks={data.rest} now={now} i18n={i18n} />
          ) : (
            <Empty>{t("schedules.home.nothingElseToday")}</Empty>
          )}
        </section>
      </div>
    </SummaryCard>
  );
}

/** Tomorrow on Home: its facility-local day and the Student's Blocks that day. */
export type Tomorrow = {
  /** Tomorrow's facility-local midnight, as an instant. */
  startsAt: string;
  blocks: board.WeekBlock[];
  /** "Nothing planned tomorrow" when nothing is (only the Facility by default, all day), else null. */
  empty: string | null;
};

async function loadTomorrow({ supabase, i18n, studentId, now }: StudentHomeContext): Promise<Tomorrow> {
  const startsAt = localToDate(`${nextDayKey(localDayKey(now))}T00:00`);
  const blocks = await board.day(supabase, i18n.t, startsAt, studentId);
  return {
    startsAt: startsAt.toISOString(),
    blocks,
    empty: isFreeDay(blocks) ? i18n.t("schedules.home.nothingTomorrow") : null,
  };
}

function TomorrowPart({ data, ctx: { i18n } }: { data: Tomorrow; ctx: StudentHomeContext }) {
  const { t, f } = i18n;
  return (
    <SummaryCard
      id="tomorrow"
      title={
        <span className="inline-flex flex-wrap items-baseline gap-x-2">
          {t("schedules.home.tomorrow")}
          <span className="text-sm font-semibold text-mute">
            {t("myWeek.dayHeading", { weekday: f.weekday(localWeekday(data.startsAt), "long"), date: f.date(data.startsAt) })}
          </span>
        </span>
      }
    >
      {data.empty !== null ? <Empty>{data.empty}</Empty> : <DayBlocks blocks={data.blocks} i18n={i18n} />}
    </SummaryCard>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "today", column: "main", order: 30, load: loadToday, Part: TodayPart }),
  studentHomePart({ id: "tomorrow", column: "main", order: 40, load: loadTomorrow, Part: TomorrowPart }),
];
