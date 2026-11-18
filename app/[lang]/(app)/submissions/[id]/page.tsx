import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { planEntryFromRow, type PlanEntry } from "@/lib/plan-entry";
import { diffUniPlan } from "@/lib/uni-plan-diff";
import { MAX_REASON_LENGTH, STATUS_TONE } from "@/lib/uni-plan-submission";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/components/weekly-plan";
import { confirmSubmission, rejectSubmission } from "../actions";

export const generateMetadata = pageTitle("submissions.review");

type Props = PageProps<"/[lang]/submissions/[id]">;

export default async function SubmissionPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
      <Submission params={params} />
    </Suspense>
  );
}

/**
 * One Uni plan submission: what confirming it would change in the student's Uni plan as it is
 * now, and the Confirm / Reject controls while it's pending.
 */
async function Submission({ params }: Pick<Props, "params">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);

  const { data: submission } = check(
    await supabase
      .from("uni_plan_submissions")
      .select(
        "id, status, submitted_at, reviewed_at, reason, entries:uni_plan_submission_entries(id, weekday, start_time, end_time, title), reviewer:profiles!uni_plan_submissions_reviewed_by_fkey(full_name, email), student:students(id, first_name, last_name, student_schedule_entries(id, weekday, start_time, end_time, title))",
      )
      .eq("id", id)
      .maybeSingle(),
  );
  if (!submission?.student) notFound();
  const { student } = submission;

  const [settings, { data: uni }] = await Promise.all([
    getSettings(supabase),
    supabase.from("locations").select("name, color").eq("role", "uni").maybeSingle(),
  ]);
  const tz = settings.timezone;
  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const pending = submission.status === "pending";
  const current = student.student_schedule_entries.map(planEntryFromRow);
  const submitted = submission.entries.map(planEntryFromRow);
  const diff = diffUniPlan(current, submitted);
  const hasChanges = diff.added.length + diff.removed.length + diff.changed.length > 0;
  const reviewer = submission.reviewer?.full_name || submission.reviewer?.email;

  const describe = (e: PlanEntry) => (
    <>
      <span className="w-24 shrink-0 font-semibold">{f.weekday(e.weekday, "long")}</span>
      <span className="tabular-nums">
        {f.clock(e.start_time)}–{f.clock(e.end_time)}
      </span>
      {e.title ? <span>{e.title}</span> : <span className="text-mute">{t("submissions.untitled")}</span>}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/submissions" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("submissions.title")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
        <Badge tone={STATUS_TONE[submission.status]}>{t(`submissions.status.${submission.status}`)}</Badge>
        <Link href={`/students/${student.id}`} className={`${btn.secondary} ms-auto`}>
          {t("submissions.studentPage")}
        </Link>
      </div>

      <div className="-mt-3 flex flex-col gap-1 text-sm">
        <p className="text-mute">{t("submissions.submittedAt", { time: f.dateTime(submission.submitted_at, tz) })}</p>
        {submission.reviewed_at && (
          <p className="font-semibold">
            {t(submission.status === "rejected" ? "submissions.rejectedBy" : "submissions.confirmedBy", {
              name: reviewer ?? "—",
              time: f.dateTime(submission.reviewed_at, tz),
            })}
            {submission.reason && <> {t("submissions.reasonIs", { reason: submission.reason })}</>}
          </p>
        )}
      </div>

      <Card title={pending ? t("submissions.changes") : t("submissions.changesNow")}>
        <p className="mb-3 text-sm text-mute">{t("submissions.changesNote")}</p>
        {!hasChanges ? (
          <Empty>{t("submissions.noChanges")}</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {diff.added.map((e) => (
              <li key={`a${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-20 shrink-0">
                  <Badge tone="blue">{t("submissions.added")}</Badge>
                </span>
                {describe(e)}
              </li>
            ))}
            {diff.changed.map(({ from, to }) => (
              <li key={`c${to.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-20 shrink-0">
                  <Badge tone="amber">{t("submissions.changed")}</Badge>
                </span>
                <span className="flex flex-wrap items-center gap-x-3 text-mute line-through">{describe(from)}</span>
                <ArrowRight className="size-4 text-mute rtl:rotate-180" aria-label={t("submissions.becomes")} />
                <span className="flex flex-wrap items-center gap-x-3">{describe(to)}</span>
              </li>
            ))}
            {diff.removed.map((e) => (
              <li key={`r${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="w-20 shrink-0">
                  <Badge>{t("submissions.removed")}</Badge>
                </span>
                <span className="flex flex-wrap items-center gap-x-3 text-mute line-through">{describe(e)}</span>
              </li>
            ))}
          </ul>
        )}
        {hasChanges && diff.unchanged.length > 0 && (
          <p className="mt-3 text-sm text-mute">{t("submissions.unchangedCount", { count: diff.unchanged.length })}</p>
        )}
      </Card>

      <Card title={t("submissions.submittedPlan")}>
        {submission.entries.length === 0 ? (
          <Empty>{t("submissions.emptyPlan")}</Empty>
        ) : (
          <WeekView entries={submitted} fixedLocation={uni} />
        )}
      </Card>

      {pending && (
        <Card title={t("submissions.decision")}>
          <p className="mb-4 text-sm text-mute">{t("submissions.decisionNote")}</p>
          <div className="flex flex-col gap-5">
            <ActionForm action={confirmSubmission} confirm={t("submissions.confirmPrompt", { name })} className="flex flex-wrap gap-2">
              <input type="hidden" name="id" value={submission.id} />
              <SubmitButton>
                <Check aria-hidden />
                {t("submissions.confirm")}
              </SubmitButton>
            </ActionForm>
            <ActionForm action={rejectSubmission} className="flex flex-wrap items-end gap-3 border-t border-line pt-5">
              <input type="hidden" name="id" value={submission.id} />
              <label className={`${label} min-w-0 flex-1 basis-64`}>
                {t("submissions.reason")}
                <input
                  name="reason"
                  maxLength={MAX_REASON_LENGTH}
                  placeholder={t("common.optional")}
                  className={input}
                />
              </label>
              <SubmitButton variant="danger">
                <X aria-hidden />
                {t("submissions.reject")}
              </SubmitButton>
            </ActionForm>
          </div>
        </Card>
      )}
    </div>
  );
}
