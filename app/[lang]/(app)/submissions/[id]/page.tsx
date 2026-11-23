import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parseId } from "@/lib/action";
import { getLocations, getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { STATUS_TONE, forReview } from "@/lib/uni-plan-submission";
import { Badge, Card, Empty, backLink } from "@/components/ui";
import { SubmissionDecision } from "@/components/submission-decision";
import { SubmissionDiff } from "@/components/submission-diff";
import { WeekView } from "@/components/weekly-plan";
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
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);

  const [submission, settings, locations] = await Promise.all([
    forReview(supabase, id),
    getSettings(supabase),
    getLocations(supabase),
  ]);
  if (!submission) notFound();
  const { student, submitted, diff, reviewer } = submission;

  const tz = settings.timezone;
  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const pending = submission.status === "pending";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/students/${student.id}`} className={backLink}>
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
