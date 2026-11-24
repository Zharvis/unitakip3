import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Dot, Empty, PageHeader, btn } from "@/components/ui";

export const generateMetadata = pageTitle("attendance.overview.title");

/**
 * The Attendance overview: the Roll calls, open ones pinned on top, then saved ones newest first,
 * each with its counts per mark and its unmarked count. Staff only; the page checks it itself.
 */
export default async function AttendancePage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("attendance.overview.title")}>
        <Link href="/attendance/new" className={btn.primary}>
          <Plus aria-hidden />
          {t("attendance.overview.new")}
        </Link>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const [list, marks] = await Promise.all([rollCalls.overview(supabase), lists.marks(supabase)]);
  if (list.length === 0) {
    return (
      <Card>
        <Empty>{t("attendance.overview.empty")}</Empty>
      </Card>
    );
  }
  return (
    <Card>
      <ul className="-my-2 flex flex-col divide-y divide-line">
        {list.map((rc) => (
          <li key={rc.id}>
            <Link href={`/attendance/${rc.id}`} className="flex flex-col gap-1 py-2.5 hover:bg-sunken/50 sm:flex-row sm:items-center sm:gap-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2 font-semibold">
                  <span className="truncate">{rc.title}</span>
                  <Badge tone={rc.status === "open" ? "amber" : "slate"}>{t(`attendance.status.${rc.status}`)}</Badge>
                </span>
                <span className="text-xs text-mute">
                  {f.dateTime(rc.startedAt)}
                  {rc.startedBy && ` · ${t("attendance.overview.startedBy", { name: rc.startedBy })}`}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mute">
                {marks
                  .filter((m) => rc.counts[m.id])
                  .map((m) => (
                    <span key={m.id} className="inline-flex items-center gap-1">
                      <Dot color={m.color} />
                      {m.name} {f.number(rc.counts[m.id])}
                    </span>
                  ))}
                <span className={rc.unmarked > 0 && rc.status === "open" ? "font-semibold text-warn" : undefined}>
                  {t("attendance.overview.unmarked", { count: rc.unmarked })}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
