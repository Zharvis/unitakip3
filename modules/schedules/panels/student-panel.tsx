import "server-only";
import Link from "next/link";
import { ArrowRight, Inbox, Pencil } from "lucide-react";
import { Badge, Card, Empty, btn } from "@/components/ui";
import { ToastHost } from "@/components/toast-host";
import type { StudentPanelProps } from "@/modules/registry";
import * as board from "../board";
import { AddExceptionButton } from "../components/exception-dialog";
import { EditableException } from "../components/exception-form";
import { ExceptionRow, ExceptionSummary } from "../components/exception-row";
import { NowNextStrip } from "../components/now-next-strip";
import { SubmissionDecision } from "../components/submission-decision";
import { SubmissionDiff } from "../components/submission-diff";
import { SubmissionHistory } from "../components/submission-history";
import { TravelTime } from "../components/travel-time";
import { WeekView } from "../components/weekly-plan";
import { getLocations } from "../data";
import { isEnded } from "../exception-days";
import * as exceptions from "../exceptions";
import { holidayModeText } from "../holiday-period";
import * as uniPlan from "../uni-plan";
import * as submissions from "../uni-plan-submission";

/** How many decided Uni plan submissions the Panel lists. */
const HISTORY_LIMIT = 10;

/**
 * Schedules' Student panel (ADR 0011), on the Student page: a pending Uni plan submission to
 * review, now and next (active Students only), the Uni plan with Travel time and pausing, the past
 * submissions, and the Student's Exceptions. The page has already found the Student.
 */
export async function StudentPanel({ supabase, i18n, student }: StudentPanelProps) {
  const { t, f } = i18n;
  const { id, publicId } = student;
  const now = new Date();

  const [plan, locations, recent, nowBlock, nextBlock, submission, decided] =
    await Promise.all([
      uniPlan.withStatus(supabase, id),
      getLocations(supabase),
      exceptions.recentOf(supabase, id, now),
      board.now(supabase, t, now, id),
      board.next(supabase, t, now, id),
      // A pending Uni plan submission, ready to review right here.
      submissions.pendingFor(supabase, id).then((p) => (p ? submissions.forReview(supabase, p.id) : null)),
      submissions.historyFor(supabase, id, { limit: HISTORY_LIMIT }),
    ]);
  // The Student was deleted between the page's read and this one.
  if (!plan) return null;
  const { expectedFrom, lastChanged: planChangedAt, outOfDate } = plan;

  const name = t("common.fullName", { first: student.firstName, last: student.lastName });

  return (
    <>
      {submission && (
        <section
          aria-labelledby="pending-submission"
          className="flex flex-col gap-3 rounded-[var(--radius-room)] bg-warn-soft p-4 text-warn"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Inbox className="size-5 shrink-0" aria-hidden />
            <h2 id="pending-submission" className="text-base font-bold">
              {t("students.pending.title")}
            </h2>
            <span className="text-sm">{t("submissions.submittedAt", { time: f.dateTime(submission.submitted_at) })}</span>
            <Link
              href={`/submissions/${submission.public_id}`}
              className="ms-auto inline-flex items-center gap-1 text-sm font-semibold hover:underline"
            >
              {t("students.pending.fullView")}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
            </Link>
          </div>
          <div className="rounded-[var(--radius-card)] bg-surface px-3 py-0.5 text-ink shadow-[var(--shadow-card)]">
            {submission.submitted.length === 0 ? (
              <p className="py-2 text-sm text-mute">{t("submissions.emptyPlan")}</p>
            ) : (
              <SubmissionDiff diff={submission.diff} />
            )}
          </div>
          <p className="text-sm">{t("students.pending.note")}</p>
          <SubmissionDecision id={submission.id} name={name} />
        </section>
      )}

      {student.isActive && <NowNextStrip now={nowBlock} next={nextBlock} from={now.toISOString()} />}

      <Card
        title={t("students.uniPlan")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {plan.holiday && <Badge tone="amber">{holidayModeText(i18n, plan.holiday, "badge")}</Badge>}
            {outOfDate && <Badge tone="amber">{t("students.outOfDate")}</Badge>}
            {plan.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
            <Link href={`/students/${publicId}/plan`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("common.edit")}
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">
          {plan.outsidePaused ? t("students.pausedNote") : t("students.uniPlanNote")}
        </p>
        <TravelTime minutes={plan.travelMinutes} t={t} />
        <p className="mb-3 text-sm">
          <span className="font-semibold">{t("students.uniPlanChanged.label")}:</span>{" "}
          {planChangedAt === null ? (
            <span className="text-mute">{t("students.uniPlanChanged.never")}</span>
          ) : (
            <time dateTime={planChangedAt}>{f.dateTime(planChangedAt)}</time>
          )}
        </p>
        {outOfDate && expectedFrom && (
          <p className="mb-3 text-sm font-semibold text-warn">
            {t("students.outOfDateNote", { date: f.isoDate(expectedFrom) })}
          </p>
        )}
        {plan.entries.length === 0 ? (
          <Empty>{t("students.noUniEntries")}</Empty>
        ) : (
          <WeekView entries={plan.entries} fixedLocation={plan.location} />
        )}
      </Card>

      <Card title={t("students.account.history")}>
        <SubmissionHistory items={decided} linked />
      </Card>

      {/* Holds the toast after removing an Exception, whose row is gone by then. */}
      <ToastHost>
        <Card
          title={t("students.exceptions.title")}
          actions={
            <AddExceptionButton
              target={{ kind: "student", studentId: id, name }}
              locations={locations}
            />
          }
        >
          <p className="mb-3 text-sm text-mute">{t("students.exceptions.hint", { days: exceptions.HIDE_AFTER_DAYS })}</p>
          {recent.length === 0 ? (
            <Empty>{t("common.noneFound")}</Empty>
          ) : (
            <ul className="flex flex-col divide-y divide-line text-sm">
              {recent.map((e) => (
                <ExceptionRow key={e.id} ended={isEnded(e, now)}>
                  <EditableException exception={e} locations={locations}>
                    <ExceptionSummary exception={e} t={t} f={f} />
                  </EditableException>
                </ExceptionRow>
              ))}
            </ul>
          )}
        </Card>
      </ToastHost>
    </>
  );
}
