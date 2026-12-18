import Link from "next/link";
import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { Card, Empty, PageHeader, btn } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { firstParam } from "@/lib/search-params";
import { HistoryWeeks, ShowFilter } from "@/modules/attendance/components/history";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import { NOT_PRESENT, historyPage, notPresentOnly } from "@/modules/attendance/history";
import { myAttendance, type MyAttendance, type MyRollCall } from "@/modules/attendance/my-attendance";
import { rateWindowCaption } from "@/modules/attendance/my-attendance-window";
import { band, formatPercent, type Band } from "@/modules/attendance/rate";
import { TakerActions } from "./taker-actions-slot";

export const generateMetadata = pageTitle("attendance.my.title");

type Props = PageProps<"/[lang]/me/attendance">;

/** How many Roll calls My attendance shows at first, and how many more each "Older roll calls" adds (`?count=`). */
const PAGE_SIZE = 30;

/**
 * My attendance (`/me/attendance`, docs/CONTEXT.md "My attendance"; ADR 0012): the signed-in
 * Student account's Attendance rate over the current Cycle (or Monday-aligned 4 weeks when none
 * covers today) with its Rate band, then every saved Roll call they were given a mark in, newest
 * first, grouped by week and day (`?count=` of them, 30 more at a time), filterable to those not
 * present (`?show=not-present`). Only their own marks; never notes, who
 * marked, unmarked rows or open Roll calls (the read, `modules/attendance/my-attendance.ts`, never
 * returns them). Roll call takers (ADR 0008) also get phone floating actions to start a new Roll
 * call or open the Roll calls list.
 */
export default async function MyAttendancePage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("attendance.my.title")} />
      <Suspense fallback={null}>
        <TakerActions />
      </Suspense>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <MyAttendanceContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function MyAttendanceContent({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, i18n, sp] = await Promise.all([requireStudent(), getI18n(), searchParams]);
  const mine = await myAttendance(supabase);
  const notPresent = firstParam(sp.show) === NOT_PRESENT;
  const filtered = notPresent ? notPresentOnly(mine.rollCalls) : mine.rollCalls;
  const { shown, next } = historyPage(filtered, firstParam(sp.count), PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <RateCard i18n={i18n} mine={mine} />
      <section className="flex flex-col gap-3" aria-labelledby="my-roll-calls">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="my-roll-calls" className="text-base font-bold text-ink-strong">
            {i18n.t("attendance.my.list")}
          </h2>
          <ShowFilter t={i18n.t} notPresent={notPresent} hrefs={{ all: myHref({ notPresent: false }), notPresent: myHref({ notPresent: true }) }} />
        </div>
        <Timeline i18n={i18n} rollCalls={shown} empty={i18n.t(notPresent && mine.rollCalls.length > 0 ? "attendance.my.emptyNotPresent" : "attendance.my.empty")} />
        {next !== null && (
          <Link href={myHref({ notPresent, count: next })} scroll={false} className={`${btn.secondary} self-center`}>
            {i18n.t("attendance.history.more")}
          </Link>
        )}
      </section>
    </div>
  );
}

const BAND_TEXT: Record<Band, string> = { green: "text-ok", yellow: "text-warn", red: "text-danger" };

/** The current-period rate as a ring in its Rate band's colour, or "—" with nothing counted. */
function RateCard({ i18n, mine: { rate, levels, window, windowSource } }: { i18n: I18n; mine: MyAttendance }) {
  const { t } = i18n;
  const shown = rate && levels ? band(rate.percent, levels) : null;
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <Card>
      <div className="flex items-center gap-5">
        <div className="relative size-28 shrink-0">
          <svg aria-hidden viewBox="0 0 100 100" className="size-full -rotate-90">
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-sunken" />
            {rate && shown && (
              <circle
                cx="50"
                cy="50"
                r={r}
                fill="none"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={c}
                strokeDashoffset={c * (1 - rate.percent / 100)}
                className={`stroke-current ${BAND_TEXT[shown]}`}
              />
            )}
          </svg>
          <div className="absolute inset-0 grid place-items-center">
            {rate && shown ? (
              <span className={`text-2xl font-extrabold tabular-nums ${BAND_TEXT[shown]}`}>{formatPercent(t, rate.percent)}</span>
            ) : (
              <span className="text-2xl font-extrabold text-mute">
                <span aria-hidden>—</span>
                <span className="sr-only">{t("attendance.report.noRate")}</span>
              </span>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <h2 className="text-base font-bold text-ink-strong">{t("attendance.my.rate")}</h2>
          {rate && shown && levels && (
            <p className="sr-only">
              {formatPercent(t, rate.percent)}
              {shown === "red" && `, ${t("attendance.report.redBand", { level: levels.lower / 100 })}`}
            </p>
          )}
          <p className="text-mute">{rateWindowCaption(i18n, window, windowSource)}</p>
          <p className="text-ink">{rate ? t("attendance.my.counted", { count: rate.counted }) : t("attendance.my.noneCounted")}</p>
        </div>
      </div>
    </Card>
  );
}

/** My attendance's URL for a filter and how many Roll calls to show. */
function myHref({ notPresent, count }: { notPresent: boolean; count?: number }): string {
  const p = new URLSearchParams();
  if (notPresent) p.set("show", NOT_PRESENT);
  if (count !== undefined) p.set("count", String(count));
  const query = p.toString();
  return query ? `/me/attendance?${query}` : "/me/attendance";
}

/** Marked Roll calls grouped by week and facility day, newest first, each with its mark. */
function Timeline({ i18n, rollCalls, empty }: { i18n: I18n; rollCalls: MyRollCall[]; empty: string }) {
  const { t, f } = i18n;
  if (rollCalls.length === 0) {
    return (
      <Card>
        <Empty>{empty}</Empty>
      </Card>
    );
  }
  return (
    <HistoryWeeks
      i18n={i18n}
      items={rollCalls}
      itemKey={(rc) => rc.rollCallId}
      item={(rc) => (
        <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-[var(--shadow-card)]">
          <MarkBadge mark={rc.mark} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-baseline justify-between gap-3">
              <span className="truncate font-semibold text-ink-strong">{rc.title}</span>
              <span className="shrink-0 text-xs text-mute tabular-nums">{f.time(rc.startedAt)}</span>
            </span>
            <span className="text-sm text-ink">{t("attendance.my.markedAs", { mark: rc.mark.name })}</span>
          </span>
        </div>
      )}
    />
  );
}
