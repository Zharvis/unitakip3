import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { BlockLine } from "@/modules/attendance/components/block-line";
import { MarkBadge } from "@/modules/attendance/components/mark-icon";
import { ofStudent } from "@/modules/attendance/student-roll-calls";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader, backLink } from "@/components/ui";

export const generateMetadata = pageTitle("attendance.student.pageTitle");

type Props = PageProps<"/[lang]/attendance/students/[id]">;

/**
 * One student's Roll calls: every one they were in, newest first, open ones tagged, each with
 * their mark (or unmarked), note and the Block stored when they were added, linking to the Roll
 * call. Inactive Students keep theirs. Staff only; the page checks it itself.
 */
export default async function StudentRollCallsPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <Link href="/attendance" className={`${backLink} mb-2`}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("attendance.take.back")}
      </Link>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <StudentRollCalls params={params} />
      </Suspense>
    </>
  );
}

async function StudentRollCalls({ params }: Pick<Props, "params">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const page = await ofStudent(supabase, id);
  if (!page) notFound();
  const { student, rollCalls } = page;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("common.fullName", { first: student.firstName, last: student.lastName })}>
        {!student.isActive && <Badge>{t("common.inactive")}</Badge>}
      </PageHeader>
      <p className="-mt-2 text-sm text-mute">{t("attendance.student.count", { count: rollCalls.length })}</p>
      <Card>
        {rollCalls.length === 0 ? (
          <Empty>{t("attendance.student.empty")}</Empty>
        ) : (
          <ul className="-my-2 flex flex-col divide-y divide-line">
            {rollCalls.map((rc) => (
              <li key={rc.rollCallId}>
                <Link href={`/attendance/${rc.rollCallId}`} className="flex flex-col gap-1 py-2.5 hover:bg-surface-hover sm:flex-row sm:items-center sm:gap-3">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className={`truncate ${rc.title ? "" : "text-mute"}`}>{rc.title ?? t("attendance.untitled")}</span>
                      {rc.status === "open" && <Badge tone="amber">{t("attendance.status.open")}</Badge>}
                    </span>
                    <span className="text-xs text-mute">{f.dateTime(rc.startedAt)}</span>
                    {rc.block && <BlockLine block={rc.block} prefixed />}
                    {rc.note && <span className="text-xs text-ink">{rc.note}</span>}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold">
                    {rc.mark ? (
                      <>
                        <MarkBadge mark={rc.mark} />
                        {rc.mark.name}
                      </>
                    ) : (
                      <span className="text-mute">{t("attendance.take.unmarked")}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
