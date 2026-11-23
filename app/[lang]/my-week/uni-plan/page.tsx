import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, Pencil, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import * as board from "@/lib/board";
import { getGroups, getSettings } from "@/lib/data";
import * as uniPlan from "@/lib/uni-plan";
import * as submissions from "@/lib/uni-plan-submission";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { NowNextStrip } from "@/components/now-next-strip";
import { SubmissionHistory } from "@/components/submission-history";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";
import { WeekView } from "@/components/weekly-plan";
import { withdrawUniPlanSubmission } from "../actions";
import { PAUSED_NOTE } from "../paused-note";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("myWeek.uniPlan.title");

/** One-off entries that ended longer ago than this are hidden (as on the staff student page). */
const HIDE_AFTER_DAYS = 7;

/** How many decided submissions the page lists. */
const HISTORY_LIMIT = 10;

/**
 * The student's own record, laid out like the staff student page (students/[id]) but read-only:
 * where they are now, their uni plan with the way to send a new one, what they sent before, the
 * one-off entries staff added and their groups. Staff notes stay staff-only.
 */
export default async function MyUniPlanPage() {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} header={false} />}>
      <MyUniPlan />
    </Suspense>
  );
}

async function MyUniPlan() {
  const [{ supabase, studentId }, { t, f }] = await Promise.all([requireStudent(), getI18n()]);
  const now = new Date();
  const since = new Date(now.getTime() - HIDE_AFTER_DAYS * 24 * 3600 * 1000);

  const [
    { data: student },
    plan,
    settings,
    groups,
    { data: exceptions },
    nowBlock,
    nextBlock,
    latest,
    decided,
  ] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name")
      .eq("id", studentId)
      .single()
      .then(check),
    uniPlan.of(supabase, studentId),
    getSettings(supabase),
    // Only the student's own Group and Clubs are readable.
    getGroups(supabase),
    supabase
      .from("student_exceptions")
      .select("id, starts_at, ends_at, title, note, location:locations(name, color)")
      .eq("student_id", studentId)
      .gte("ends_at", since.toISOString())
      .order("starts_at")
      .then(check),
    board.now(supabase, t, now, studentId),
    board.next(supabase, t, now, studentId),
    submissions.latestFor(supabase, studentId),
    submissions.historyFor(supabase, studentId, { limit: HISTORY_LIMIT }),
  ]);

  if (!plan) notFound();
  const pending = latest?.status === "pending" ? latest : null;
  const { entries } = plan;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.01em]">
          {t("common.fullName", { first: student.first_name, last: student.last_name })}
        </h1>
        {settings.holiday_mode && <Badge tone="amber">{t("common.holidayModeOn")}</Badge>}
      </div>

      {pending && (
        <Notice tone="amber">
          {t("myWeek.uniPlan.pendingNote", { time: f.dateTime(pending.submitted_at) })}
        </Notice>
      )}

      <NowNextStrip
        now={nowBlock}
        next={nextBlock}
        from={now.toISOString()}
      />

      <Card
        title={t("myWeek.uniPlan.title")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {plan.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
            {pending && (
              <ActionForm action={withdrawUniPlanSubmission} confirm={t("myWeek.uniPlan.withdrawConfirm")}>
                <input type="hidden" name="id" value={pending.id} />
                <SubmitButton variant="danger">
                  <Undo2 aria-hidden />
                  {t("myWeek.uniPlan.withdraw")}
                </SubmitButton>
              </ActionForm>
            )}
            <Link href="/my-week/uni-plan/edit" className={btn.secondary}>
              <Pencil aria-hidden />
              {t("myWeek.uniPlan.change")}
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">{plan.paused ? t(PAUSED_NOTE[plan.paused]) : t("myWeek.uniPlan.note")}</p>
        <p className="mb-3 text-sm">
          <span className="font-semibold">{t("students.travelTime.label")}:</span>{" "}
          {plan.travelMinutes === null ? (
            <span className="text-mute">{t("students.travelTime.notSet")}</span>
          ) : (
            t("students.travelTime.minutes", { minutes: plan.travelMinutes })
          )}
        </p>
        {entries.length === 0 ? (
          <Empty>{t("myWeek.uniPlan.empty")}</Empty>
        ) : (
          <WeekView entries={entries} fixedLocation={plan.location} />
        )}
      </Card>

      <Card title={t("myWeek.uniPlan.history")}>
        <SubmissionHistory items={decided} />
      </Card>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card title={t("students.exceptions.title")}>
          <p className="mb-3 text-sm text-mute">{t("myWeek.exceptions.hint", { days: HIDE_AFTER_DAYS })}</p>
          {exceptions.length === 0 ? (
            <Empty>{t("common.noneFound")}</Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-line text-sm">
              {exceptions.map((e) => (
                <li key={e.id} className={`flex flex-wrap items-center gap-3 py-2 ${new Date(e.ends_at) < now ? "opacity-50" : ""}`}>
                  <span className="text-xs tabular-nums">
                    {f.dateTime(e.starts_at)}
                    <ArrowRight className="mx-1 inline size-3 rtl:rotate-180" aria-label={t("students.exceptions.range")} />
                    {f.dateTime(e.ends_at)}
                  </span>
                  <span className="font-medium">{e.title}</span>
                  <span className="inline-flex items-center gap-1">
                    <Dot color={e.location?.color} />
                    {e.location?.name}
                  </span>
                  {e.note && <span className="text-mute">{e.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t("students.groups.title")}>
          {groups.length === 0 ? (
            <Empty>{t("myWeek.groups.none")}</Empty>
          ) : (
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {groups.map((g) => (
                <li key={g.id} className="inline-flex items-center gap-1.5">
                  <Dot color={g.color} />
                  {g.name}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
