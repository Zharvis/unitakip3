import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Send, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import * as board from "@/modules/schedules/board";
import { lacksUniPlan } from "@/modules/schedules/needs-attention";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { latestFor } from "@/modules/schedules/uni-plan-submission";
import { shownWeek, weekInstant } from "@/modules/schedules/my-week";
import type { Block } from "@/modules/schedules/block";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";
import { localDayKey, localWeekday } from "@/lib/time";
import { withdrawUniPlanSubmission } from "./actions";
import { pausedNote } from "./paused-note";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("myWeek.title");

type Props = PageProps<"/[lang]/my-week">;

/**
 * My week: the home page of a Student account (see docs/CONTEXT.md), in the student shell
 * (./layout.tsx). RLS scopes every query to the student's own data; the board-read module
 * (modules/schedules/board.ts) answers now, next and the week. The prompt to send a uni plan shows while the
 * student has none, or while theirs is out of date and they haven't sent a new one; otherwise the
 * plan lives on its own tab (./uni-plan). `?week=next` shows next week's calendar instead of this
 * week's; now and coming up next always describe the present.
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

  const [plan, current, next, week, latest, freshness] = await Promise.all([
      uniPlan.of(supabase, studentId),
      board.now(supabase, t, now, studentId),
      board.next(supabase, t, now, studentId),
      // The facility-local week (Monday to Sunday) shown: this one or the next.
      board.week(supabase, t, weekInstant(now, shown), studentId),
      // The latest submission: pending, or how staff decided it.
      latestFor(supabase, studentId),
      uniPlan.outOfDate(supabase, studentId),
    ]);
  if (!plan) notFound();

  const pending = latest?.status === "pending" ? latest : null;
  // Only confirmed and rejected submissions have a review time.
  const decision = latest?.reviewed_at
    ? {
        status: latest.status,
        values: { sent: f.dateTime(latest.submitted_at), time: f.dateTime(latest.reviewed_at) },
        reason: latest.reason,
      }
    : null;

  const missing = lacksUniPlan(plan.entries.length, latest?.status ?? null);
  // A new semester: a plan not changed since "Uni plans expected from" is asked for again, paused
  // or not, until they send one (a pending submission) or it changes.
  const { expectedFrom } = freshness;
  const outOfDate = !missing && !pending && freshness.outOfDate;
  const askForUniPlan = missing || outOfDate;
  const paused = pausedNote(i18n, plan);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("myWeek.title")}</h1>

      {paused && <Notice tone="amber">{paused}</Notice>}

      {askForUniPlan && (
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
              <Link href="/my-week/uni-plan/edit" className={btn.primary}>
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
            when={current.endsAt && t("myWeek.until", { time: f.time(current.endsAt) })}
            oneOffLabel={t("board.oneOff")}
            clubLabel={t("board.club")}
          />
        )}

        {next ? (
          <BlockCard
            heading={t("next.title")}
            block={next.block}
            when={t(f.date(next.startsAt) !== f.date(now) ? "myWeek.fromTomorrow" : "myWeek.from", {
              time: f.time(next.startsAt),
            })}
            oneOffLabel={t("board.oneOff")}
            clubLabel={t("board.club")}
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
                href={w === "this" ? "/my-week" : "/my-week?week=next"}
                aria-current={w === shown ? "page" : undefined}
                className={w === shown ? btn.primary : btn.ghost}
              >
                {t(w === "this" ? "myWeek.week" : "myWeek.nextWeek")}
              </Link>
            ))}
          </nav>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {week.map((day) => (
            <Card
              key={day.date}
              title={
                <span className="flex items-center gap-2">
                  {t("myWeek.dayHeading", { weekday: f.weekday(localWeekday(day.startsAt), "long"), date: f.date(day.startsAt) })}
                  {thisWeek && day.date === localDayKey(now) && <Badge tone="blue">{t("myWeek.today")}</Badge>}
                </span>
              }
            >
              <ol className="-mx-2 flex flex-col">
                {day.blocks.map(({ block, startsAt, endsAt }) => {
                  const isNow = thisWeek && Date.parse(startsAt) <= now.getTime() && now.getTime() < Date.parse(endsAt);
                  return (
                    <li
                      key={startsAt}
                      aria-current={isNow ? "time" : undefined}
                      className={`flex items-baseline gap-3 border-t border-line px-2 py-2 text-sm first:border-t-0 ${
                        isNow ? "rounded-[0.75rem] bg-pine-soft" : ""
                      }`}
                    >
                      <span className={`${f.is12h ? "w-[9.5rem]" : "w-[6.5rem]"} shrink-0 tabular-nums text-mute`}>
                        {t("myWeek.timeRange", { start: f.time(startsAt), end: f.time(endsAt) })}
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Dot color={block.color} />
                        <span className={block.source === "default" ? "text-mute" : "font-semibold"}>{block.label}</span>
                        {block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
                        {block.club && <Badge>{t("board.club")}</Badge>}
                        {block.detail && <span className="text-mute">{block.detail}</span>}
                        {block.place && (
                          <span className="inline-flex items-center gap-1 text-mute">
                            <Dot color={block.place.color} />
                            {block.place.name}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

function BlockCard({
  heading,
  block,
  when,
  oneOffLabel,
  clubLabel,
}: {
  heading: string;
  block: Block;
  when: string | null;
  oneOffLabel: string;
  clubLabel: string;
}) {
  return (
    <section
      className="room flex flex-col gap-1 p-4"
      style={{ "--c": block.color ?? undefined } as React.CSSProperties}
    >
      <h2 className="text-sm font-bold text-mute">{heading}</h2>
      <p className="flex flex-wrap items-center gap-2">
        <Dot color={block.color} />
        <span className="room-ink text-xl font-bold">{block.label}</span>
        {block.oneOff && <Badge tone="red">{oneOffLabel}</Badge>}
        {block.club && <Badge>{clubLabel}</Badge>}
      </p>
      {(block.detail || block.place) && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-mute">
          {block.detail && <span>{block.detail}</span>}
          {block.place && (
            <span className="inline-flex items-center gap-1">
              <Dot color={block.place.color} />
              {block.place.name}
            </span>
          )}
        </p>
      )}
      {when && <p className="text-sm font-semibold">{when}</p>}
    </section>
  );
}
