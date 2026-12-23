import { Suspense } from "react";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { ListSkeleton } from "@/components/skeleton";
import { guestModules } from "@/modules/registry";
import { AdminConsole } from "./admin-console";

export const generateMetadata = pageTitle("administration.title");

export default async function AdminPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("admin.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={6} />}>
        <AdminConsole guestModules={guestModules} />
      </Suspense>
    </>
  );
}
