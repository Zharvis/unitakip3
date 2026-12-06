import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Pencil, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import * as board from "@/modules/schedules/board";
import { getGroups } from "@/lib/groups";
import { holidayModeText } from "@/modules/schedules/holiday-period";
import * as exceptions from "@/modules/schedules/exceptions";
import * as uniPlan from "@/modules/schedules/uni-plan";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ExceptionRow, ExceptionSummary } from "@/modules/schedules/components/exception-row";
import { NowNextStrip } from "@/modules/schedules/components/now-next-strip";
import { SubmissionHistory } from "@/modules/schedules/components/submission-history";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import { withdrawUniPlanSubmission } from "../actions";
import { pausedNote } from "@/modules/schedules/paused-note";
import { DetailSkeleton } from "@/components/skeleton";
import { TravelTime } from "@/modules/schedules/components/travel-time";

export const generateMetadata = pageTitle("myWeek.uniPlan.title");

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
  const [{ supabase, studentId }, i18n] = await Promise.all([requireStudent(), getI18n()]);
  const { t, f } = i18n;
  const now = new Date();

  const [
    { data: student },
    plan,
    groups,
    recent,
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
    // Only the student's own Group and Clubs are readable.
    getGroups(supabase),
    exceptions.recentOf(supabase, studentId, now),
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
        {plan.holiday && <Badge tone="amber">{holidayModeText(i18n, plan.holiday, "badge")}</Badge>}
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
            <Link href="/me/week/uni-plan/edit" className={btn.secondary}>
              <Pencil aria-hidden />
              {t("myWeek.uniPlan.change")}
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">{pausedNote(i18n, plan) ?? t("myWeek.uniPlan.note")}</p>
        <TravelTime minutes={plan.travelMinutes} t={t} />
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
          <p className="mb-3 text-sm text-mute">{t("myWeek.exceptions.hint", { days: exceptions.HIDE_AFTER_DAYS })}</p>
          {recent.length === 0 ? (
            <Empty>{t("common.noneFound")}</Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-line text-sm">
              {recent.map((e) => (
                <ExceptionRow key={e.id} ended={new Date(e.endsAt) < now}>
                  <ExceptionSummary exception={e} t={t} f={f} showCreator={false} />
                </ExceptionRow>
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
