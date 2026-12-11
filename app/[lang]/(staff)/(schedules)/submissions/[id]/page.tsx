import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parsePublicId } from "@/lib/action";
import { getLocations } from "@/modules/schedules/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { studentHref } from "@/lib/routes";
import { forReviewByPublicId } from "@/modules/schedules/uni-plan-submission";
import { STATUS_TONE } from "@/modules/schedules/uni-plan-submission-limits";
import { Badge, Card, Empty, backLink } from "@/components/ui";
import { SubmissionDecision } from "@/modules/schedules/components/submission-decision";
import { SubmissionDiff } from "@/modules/schedules/components/submission-diff";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("submissions.review");

type Props = PageProps<"/[lang]/submissions/[id]">;

export default async function SubmissionPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Submission params={params} />
    </Suspense>
  );
}

/**
 * One Uni plan submission: what confirming it would change in the student's Uni plan as it is
 * now, and the Confirm / Reject controls while it's pending.
 */
async function Submission({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);

  const [submission, locations] = await Promise.all([
    forReviewByPublicId(supabase, publicId),
    getLocations(supabase),
  ]);
  if (!submission) notFound();
  const { student, submitted, diff, reviewer } = submission;

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const pending = submission.status === "pending";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={studentHref(student.public_id)} className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("submissions.studentPage")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
        <Badge tone={STATUS_TONE[submission.status]}>{t(`submissions.status.${submission.status}`)}</Badge>
        <Link href="/submissions" className={`${backLink} ms-auto`}>
          {t("submissions.allLink")}
        </Link>
      </div>

      <div className="-mt-3 flex flex-col gap-1 text-sm">
        <p className="text-mute">{t("submissions.submittedAt", { time: f.dateTime(submission.submitted_at) })}</p>
        {submission.reviewed_at && (
          <p className="font-semibold">
            {t(submission.status === "rejected" ? "submissions.rejectedBy" : "submissions.confirmedBy", {
              name: reviewer ?? "—",
              time: f.dateTime(submission.reviewed_at),
            })}
            {submission.reason && <> {t("submissions.reasonIs", { reason: submission.reason })}</>}
          </p>
        )}
      </div>

      <Card title={pending ? t("submissions.changes") : t("submissions.changesNow")}>
        <p className="mb-3 text-sm text-mute">{t("submissions.changesNote")}</p>
        <SubmissionDiff diff={diff} />
      </Card>

      <Card title={t("submissions.submittedPlan")}>
        {submitted.length === 0 ? (
          <Empty>{t("submissions.emptyPlan")}</Empty>
        ) : (
          <WeekView entries={submitted} fixedLocation={locations.find((l) => l.role === "uni")} />
        )}
      </Card>

      {pending && (
        <Card title={t("submissions.decision")}>
          <p className="mb-4 text-sm text-mute">{t("submissions.decisionNote")}</p>
          <SubmissionDecision id={submission.id} name={name} />
        </Card>
      )}
    </div>
  );
}
