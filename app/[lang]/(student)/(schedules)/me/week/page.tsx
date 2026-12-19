import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Send, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import * as board from "@/modules/schedules/board";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { shownWeek, weekInstant } from "@/modules/schedules/my-week";
import { BlockCard, DayBlocks } from "@/modules/schedules/components/day-blocks";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, Notice, btn } from "@/components/ui";
import { localDayKey, localWeekday } from "@/lib/time";
import { withdrawUniPlanSubmission } from "./actions";
import { pausedNote } from "@/modules/schedules/paused-note";
import { blockEnd } from "@/modules/schedules/block-times";
import { DetailSkeleton } from "@/components/skeleton";
import { ScrollIntoViewOnOpen } from "@/components/scroll-to-hash";

export const generateMetadata = pageTitle("myWeek.title");

type Props = PageProps<"/[lang]/me/week">;

/**
 * My week: a Student account's week (see docs/CONTEXT.md), in the student shell
 * (./layout.tsx). RLS scopes every query to the student's own data; the board-read module
 * (modules/schedules/board.ts) answers now, next and the week. The prompt to send a uni plan shows while the
 * student has none, or while theirs is out of date and they haven't sent a new one; otherwise the
 * plan lives on its own tab (./uni-plan). `?week=next` shows next week's calendar instead of this
 * week's; now and coming up next always describe the present. This week opens scrolled to today.
 */
export default async function MyWeekPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} header={false} />}>
      <MyWeek searchParams={searchParams} />
    </Suspense>
  );
}

async function MyWeek({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase, studentId }, i18n, sp] = await Promise.all([requireStudent(), getI18n(), searchParams]);
  const { t, f } = i18n;
  const now = new Date();
  const shown = shownWeek(sp.week);
  // Today and the current Block are only in this week.
  const thisWeek = shown === "this";

  const [plan, current, next, week] = await Promise.all([
      // The plan with its freshness and latest submission: pending, or how staff decided it.
      uniPlan.withStatus(supabase, studentId),
      board.now(supabase, t, now, studentId),
      board.next(supabase, t, now, studentId),
      // The facility-local week (Monday to Sunday) shown: this one or the next.
      board.week(supabase, t, weekInstant(now, shown), studentId),
    ]);
  if (!plan) notFound();

  const { latest, ask, expectedFrom } = plan;
  const pending = latest?.status === "pending" ? latest : null;
  // Only confirmed and rejected submissions have a review time.
  const decision = latest?.reviewed_at
    ? {
        status: latest.status,
        values: { sent: f.dateTime(latest.submitted_at), time: f.dateTime(latest.reviewed_at) },
        reason: latest.reason,
      }
    : null;

  // A new semester: a plan not changed since "Uni plans expected from" is asked for again, paused
  // or not, until they send one (a pending submission) or it changes.
  const outOfDate = ask === "outOfDate";
  const paused = pausedNote(i18n, plan);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("myWeek.title")}</h1>

      {paused && <Notice tone="amber">{paused}</Notice>}

      {ask !== null && (
        <Card
          title={
            <span className="flex items-center gap-2">
              {t(outOfDate ? "myWeek.uniPlan.expectedTitle" : "myWeek.uniPlan.missingTitle")}
              {pending && <Badge tone="amber">{t("myWeek.uniPlan.pending")}</Badge>}
            </span>
          }
        >
          {pending ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-sm">
                {t("myWeek.uniPlan.pendingNote", { time: f.dateTime(pending.submitted_at) })}
              </p>
              <ActionForm action={withdrawUniPlanSubmission} confirm={t("myWeek.uniPlan.withdrawConfirm")}>
                <input type="hidden" name="id" value={pending.id} />
                <SubmitButton variant="danger">
                  <Undo2 aria-hidden />
                  {t("myWeek.uniPlan.withdraw")}
                </SubmitButton>
              </ActionForm>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              {decision?.status === "rejected" && (
                <p className="text-sm font-semibold">
                  {t("myWeek.uniPlan.rejected", decision.values)}
                  {decision.reason && <> {t("myWeek.uniPlan.rejectedReason", { reason: decision.reason })}</>}
                </p>
              )}
              <p className="text-sm text-mute">
                {outOfDate && expectedFrom
                  ? t("myWeek.uniPlan.expectedNote", { date: f.isoDate(expectedFrom) })
                  : t("myWeek.uniPlan.missingNote")}
              </p>
              <Link href="/me/week/uni-plan/edit" className={btn.primary}>
                <Send aria-hidden />
                {t("myWeek.uniPlan.send")}
              </Link>
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {current && (
          <BlockCard
            heading={t("next.now")}
            block={current.block}
            when={current.endsAt && t("myWeek.until", { time: blockEnd(f, current.endsAt, now) })}
            i18n={i18n}
          />
        )}

        {next ? (
          <BlockCard
            heading={t("next.title")}
            block={next.block}
            when={t(f.date(next.startsAt) !== f.date(now) ? "myWeek.fromTomorrow" : "myWeek.from", {
              time: f.time(next.startsAt),
            })}
            i18n={i18n}
          />
        ) : (
          <Card title={t("next.title")}>
            <Empty>{t("next.none")}</Empty>
          </Card>
        )}
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{t(thisWeek ? "myWeek.week" : "myWeek.nextWeek")}</h2>
          <nav className="flex gap-1 text-sm" aria-label={t("myWeek.weekSwitch")}>
            {(["this", "next"] as const).map((w) => (
              <Link
                key={w}
                href={w === "this" ? "/me/week" : "/me/week?week=next"}
                aria-current={w === shown ? "page" : undefined}
                className={w === shown ? btn.current : btn.ghost}
              >
                {t(w === "this" ? "myWeek.week" : "myWeek.nextWeek")}
              </Link>
            ))}
          </nav>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {week.map((day) => {
            const isToday = thisWeek && day.date === localDayKey(now);
            return (
              <Card
                key={day.date}
                id={isToday ? "today" : undefined}
                className={isToday ? "scroll-mt-20" : ""}
                title={
                  <span className="flex items-center gap-2">
                    {t("myWeek.dayHeading", { weekday: f.weekday(localWeekday(day.startsAt), "long"), date: f.date(day.startsAt) })}
                    {isToday && <Badge tone="blue">{t("myWeek.today")}</Badge>}
                  </span>
                }
              >
                <DayBlocks blocks={day.blocks} now={thisWeek ? now : undefined} i18n={i18n} />
              </Card>
            );
          })}
        </div>
        {/* The week opens at today rather than at Monday. */}
        {thisWeek && <ScrollIntoViewOnOpen id="today" />}
      </section>
    </div>
  );
}
