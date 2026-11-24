import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ListSkeleton } from "@/components/skeleton";
import { Card, Empty, PageHeader } from "@/components/ui";

export const generateMetadata = pageTitle("attendance.overview.title");

/**
 * The Attendance overview: the Roll calls, open ones first. Staff only; the page checks it itself.
 * Starting and listing Roll calls arrive with #104, so for now it is empty.
 */
export default async function AttendancePage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("attendance.overview.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  const [, { t }] = await Promise.all([requireStaff(), getI18n()]);
  return (
    <Card>
      <Empty>{t("attendance.overview.empty")}</Empty>
    </Card>
  );
}
