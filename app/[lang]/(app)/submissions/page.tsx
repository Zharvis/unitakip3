import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { pendingQueue } from "@/lib/uni-plan-submission";
import { Card, Empty, PageHeader, backLink } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("submissions.title");

/**
 * Pending Uni plan submissions, oldest first (see docs/CONTEXT.md). Staff usually review them on
 * the student's page; this list is reached from Settings.
 */
export default async function SubmissionsPage() {
  const { t } = await getI18n();
  return (
    <>
      <Link href="/settings" className={`${backLink} mb-3`}>
        <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
        {t("settings.title")}
      </Link>
      <PageHeader title={t("submissions.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={5} />}>
        <PendingSubmissions />
      </Suspense>
    </>
  );
}

async function PendingSubmissions() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [settings, submissions] = await Promise.all([getSettings(supabase), pendingQueue(supabase)]);

  return (
    <Card>
      <p className="mb-3 text-sm text-mute">{t("submissions.note")}</p>
      {submissions.length === 0 ? (
        <Empty>{t("submissions.none")}</Empty>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {submissions.map((s) => (
            <li key={s.id} className="border-t border-line first:border-t-0">
              <Link
                href={`/submissions/${s.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-0.5 rounded-[0.75rem] px-2 py-2.5 text-sm hover:bg-sunken"
              >
                <span className="font-semibold">
                  {s.student && t("common.sortName", { first: s.student.first_name, last: s.student.last_name })}
                </span>
                <span className="text-mute">
                  {t("submissions.submittedAt", { time: f.dateTime(s.submitted_at, settings.timezone) })}
                </span>
                <span className="text-mute">{t("submissions.entryCount", { count: s.entryCount })}</span>
                <span className="ms-auto inline-flex items-center gap-1 font-semibold text-pine">
                  {t("submissions.review")}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
