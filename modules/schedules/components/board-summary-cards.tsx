import "server-only";
import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { localDayKey } from "@/lib/time";
import { SummaryCard, SummaryRow, SummaryRows } from "@/components/summary-card";
import { Dot } from "@/components/ui";
import * as exceptions from "../exceptions";
import { pendingCount } from "../uni-plan-submission";

/** How many Exceptions the card lists before "+N more". */
const LISTED = 4;
const DAY_MS = 24 * 3600 * 1000;

/**
 * The Live board's way on to the rest of Schedules (ADR 0016), below the board: a card for the
 * Exceptions running or starting in the next 24 hours, and one for the Uni plans waiting for
 * review. The page checks access itself.
 */
export async function BoardSummaryCards() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const now = new Date();
  const [upcoming, pending] = await Promise.all([
    exceptions.inPeriod(supabase, { from: now, until: new Date(now.getTime() + DAY_MS) }),
    pendingCount(supabase),
  ]);
  const shown = upcoming.slice(0, LISTED);
  // A running Exception shows when it ends, an upcoming one when it starts (with its day when that isn't today).
  const when = (e: exceptions.PeriodException) =>
    new Date(e.startsAt) <= now
      ? t("board.untilTime", { time: f.time(e.endsAt) })
      : localDayKey(e.startsAt) === localDayKey(now)
        ? f.time(e.startsAt)
        : f.dateTime(e.startsAt);

  return (
    <div className="mt-6 flex flex-col gap-4 print:hidden">
      <SummaryCard id="exceptions" title={t("nav.exceptions")} link={{ href: "/exceptions", label: t("nav.exceptions") }}>
        {shown.length === 0 ? (
          <p className="text-sm text-mute">{t("summaryCards.exceptionsNone")}</p>
        ) : (
          <SummaryRows>
            {shown.map((e) => (
              <SummaryRow key={e.id} href="/exceptions" trailing={when(e)}>
                <Dot color={e.location.color} />
                <span className="truncate font-semibold">
                  {t("common.fullName", { first: e.student.firstName, last: e.student.lastName })}
                </span>
                {e.title && <span className="truncate text-xs text-mute">{e.title}</span>}
              </SummaryRow>
            ))}
            {upcoming.length > LISTED && (
              <li className="pt-1 text-xs text-mute">{t("summaryCards.exceptionsMore", { count: upcoming.length - LISTED })}</li>
            )}
          </SummaryRows>
        )}
      </SummaryCard>
      <SummaryCard id="uni-plans" title={t("nav.uniPlans")} link={{ href: "/submissions", label: t("nav.uniPlans") }}>
        {pending > 0 ? (
          <Link href="/submissions" className="text-sm font-semibold text-ink underline decoration-line underline-offset-4">
            {t("nav.pendingSubmissions", { count: pending })}
          </Link>
        ) : (
          <p className="text-sm text-mute">{t("summaryCards.uniPlansNone")}</p>
        )}
      </SummaryCard>
    </div>
  );
}
